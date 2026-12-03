"""Run the locked N4 audio plan through the CosyVoice HTTP API with resumable output."""

import argparse
import base64
from concurrent.futures import ThreadPoolExecutor, as_completed
import hashlib
import json
import os
from pathlib import Path
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request


REPO = Path(__file__).resolve().parent.parent
MODEL = 'cosyvoice-v2'
VOICE = 'loongtomoka_v2'
MAX_AUDIO_BYTES = 2 * 1024 * 1024


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def is_mp3(audio):
    offset = 0
    if audio.startswith(b'ID3') and len(audio) >= 10 and max(audio[6:10]) < 128:
        offset = 10 + sum(byte << (7 * index) for index, byte in enumerate(reversed(audio[6:10])))
    return len(audio) > offset + 128 and audio[offset] == 255 and audio[offset + 1] & 224 == 224


def write_atomic(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + '.tmp')
    temporary.write_bytes(data)
    temporary.replace(path)


def metadata_path(audio):
    return audio.with_suffix('.json')


def use_existing(audio, request):
    if not audio.exists():
        return False
    if not metadata_path(audio).is_file():
        raise ValueError('cached MP3 has no synthesis metadata')
    metadata = json.loads(metadata_path(audio).read_text(encoding='utf-8'))
    if metadata.get('request') != request:
        raise ValueError('cached MP3 belongs to a different request; use a new batch path')
    data = audio.read_bytes()
    if not is_mp3(data) or metadata.get('sha256') != sha256(data):
        raise ValueError('cached MP3 fingerprint does not match')
    return True


def save_clip(audio, data, request, characters):
    if not is_mp3(data) or len(data) > MAX_AUDIO_BYTES:
        raise ValueError('invalid MP3 bytes from synthesis')
    metadata = {'sha256': sha256(data), 'request': request, 'characters': characters}
    write_atomic(metadata_path(audio), (json.dumps(metadata, ensure_ascii=False) + '\n').encode())
    write_atomic(audio, data)


def reuse_clip(audio, source, expected_sha):
    request = {'reusedSha256': expected_sha}
    if use_existing(audio, request):
        return
    data = source.read_bytes()
    if sha256(data) != expected_sha:
        raise ValueError('approved MP3 fingerprint does not match the plan')
    save_clip(audio, data, request, 0)


def validate_plan(plan):
    if plan.get('model') != MODEL or plan.get('voice') != VOICE or not plan.get('entries'):
        raise ValueError('expected the locked CosyVoice-v2 Japanese voice plan')
    seen = set()
    for row in plan['entries']:
        number = row['number']
        if not isinstance(number, int) or not 1 <= number <= 9999 or number in seen:
            raise ValueError('audio numbers must be unique positive integers up to 9999')
        if row['audio'] != f'audio/{number:04d}.mp3':
            raise ValueError('audio path differs from the numbered path')
        if 'reusedFrom' in row:
            origin = row['reusedFrom']
            source = (REPO / origin['path']).resolve()
            if (not re.fullmatch(r'[a-f0-9]{64}', origin['sha256'])
                    or not source.is_relative_to(REPO / '.local') or source.suffix != '.mp3'):
                raise ValueError('invalid approved recording binding')
        elif not isinstance(row.get('text'), str) or not row['text'].strip() or re.search(r'[<>]', row['text']):
            raise ValueError('invalid plain Japanese synthesis input')
        seen.add(number)


def settings():
    path = REPO / '.env'
    config = {}
    if path.is_file():
        for line in path.read_text(encoding='utf-8-sig').splitlines():
            match = re.fullmatch(r'\s*(DASHSCOPE_(?:API_KEY|HOST|SPACE_ID))\s*=\s*(.*?)\s*', line)
            if match:
                config[match[1]] = match[2].strip('"\'')
    for name in ('DASHSCOPE_API_KEY', 'DASHSCOPE_HOST', 'DASHSCOPE_SPACE_ID'):
        if os.environ.get(name):
            config[name] = os.environ[name]
    key = config.get('DASHSCOPE_API_KEY')
    host = config.get('DASHSCOPE_HOST')
    if not host:
        space = config.get('DASHSCOPE_SPACE_ID')
        host = f'{space}.cn-beijing.maas.aliyuncs.com' if space else 'dashscope.aliyuncs.com'
    host = host.removeprefix('https://').removesuffix('/')
    if not key or not re.fullmatch(r'(?:[a-z0-9-]+\.cn-beijing\.maas\.aliyuncs\.com|dashscope\.aliyuncs\.com)', host):
        raise ValueError('missing DashScope credentials or invalid API host')
    return key, f'https://{host}/api/v1/services/audio/tts/SpeechSynthesizer'


def get_audio(key, endpoint, request):
    body = json.dumps(request, ensure_ascii=False).encode()
    opener = urllib.request.build_opener(NoRedirect)
    post = urllib.request.Request(endpoint, data=body, headers={
        'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json',
    })
    with opener.open(post, timeout=30) as reply:
        value = json.load(reply)
    audio = value.get('output', {}).get('audio', {})
    if audio.get('data'):
        data = base64.b64decode(audio['data'], validate=True)
    else:
        target = urllib.parse.urlsplit(audio.get('url', ''))
        if (target.scheme not in ('http', 'https') or not target.hostname or target.netloc != target.hostname
                or not target.hostname.endswith(('.aliyuncs.com', '.alicdn.com'))):
            raise ValueError('invalid signed audio download URL')
        with opener.open(target._replace(scheme='https').geturl(), timeout=25) as reply:
            data = reply.read(MAX_AUDIO_BYTES + 1)
    return data, value.get('usage', {}).get('characters', 0)


def stop_batch(http_status, provider_code):
    return http_status in (401, 403) or bool(re.search(r'AllocationQuota|Arrearage', provider_code, re.I))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('plan', type=Path)
    parser.add_argument('--only', help='comma-separated audio numbers for a pilot')
    parser.add_argument('--jobs', type=int, default=8, choices=range(1, 13))
    parser.add_argument('--pace', type=float, default=.42, help='minimum seconds between requests')
    args = parser.parse_args()
    if not .2 <= args.pace <= 10:
        parser.error('--pace must be between .2 and 10 seconds')
    plan = json.loads(args.plan.read_text(encoding='utf-8-sig'))
    validate_plan(plan)
    rows = plan['entries']
    if args.only:
        selected = {int(number) for number in args.only.split(',')}
        rows = [row for row in rows if row['number'] in selected]
        if len(rows) != len(selected):
            parser.error('unknown audio number in --only')
    key, endpoint = settings()
    lock = threading.Lock()
    stopped = threading.Event()
    last = 0
    delay = args.pace

    def run(row):
        nonlocal last, delay
        audio = args.plan.parent / row['audio']
        if 'reusedFrom' in row:
            origin = row['reusedFrom']
            reuse_clip(audio, REPO / origin['path'], origin['sha256'])
            return 'reused', 0
        request = {'model': MODEL, 'input': {
            'text': row['text'], 'voice': VOICE, 'format': 'mp3', 'sample_rate': 24000,
            'language_hints': ['ja'], 'enable_aigc_tag': True,
        }}
        if use_existing(audio, request):
            return 'cached', 0
        for attempt in range(3):
            with lock:
                if stopped.is_set():
                    return 'skipped', 0
                time.sleep(max(0, delay - (time.monotonic() - last)))
                last = time.monotonic()
            try:
                data, characters = get_audio(key, endpoint, request)
                save_clip(audio, data, request, characters)
                return 'generated', characters
            except urllib.error.HTTPError as error:
                code = error.code
                if code == 429:
                    with lock:
                        delay = min(1.2, delay + .04)
                try:
                    provider_code = json.load(error).get('code', '')
                except (ValueError, OSError, AttributeError):
                    provider_code = ''
                limited = re.fullmatch(r'[A-Za-z0-9_.-]+', provider_code or '') if isinstance(provider_code, str) else None
                if stop_batch(code, provider_code if limited else ''):
                    stopped.set()
                if stopped.is_set() or code not in (408, 429, 500, 502, 503, 504) or attempt == 2:
                    return f'HTTP {code}' + (f'/{provider_code}' if limited else ''), 0
            except (OSError, ValueError) as error:
                if attempt == 2:
                    return type(error).__name__, 0
            time.sleep(1.5 * (attempt + 1))
        return 'skipped', 0

    counts = dict.fromkeys(('generated', 'reused', 'cached', 'skipped', 'failed'), 0)
    failures = []
    billed = 0
    print(f'Queued {len(rows)} recordings ({MODEL}/{VOICE})', flush=True)
    with ThreadPoolExecutor(max_workers=args.jobs) as pool:
        futures = {pool.submit(run, row): row['number'] for row in rows}
        for index, future in enumerate(as_completed(futures), 1):
            number = futures[future]
            try:
                result, characters = future.result()
            except (OSError, ValueError) as error:
                result, characters = str(error), 0
            if result in counts:
                counts[result] += 1
            else:
                counts['failed'] += 1
                failures.append(number)
                print(f'#{number:04d} {result}', flush=True)
            if isinstance(characters, int):
                billed += characters
            if index % 25 == 0 or index == len(rows):
                print(f'{index}/{len(rows)} {counts} billable characters this run={billed}', flush=True)
    return int(bool(failures or counts['skipped']))


if __name__ == '__main__':
    raise SystemExit(main())
