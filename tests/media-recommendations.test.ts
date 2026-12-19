import assert from "node:assert/strict";
import { mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { loadMediaRecommendations, parseMediaRecommendations } from "../src/content/media-recommendations.ts";
import { filterMediaRecommendations } from "../src/domain/media-recommendations.ts";

const base = {
  titleZh: "测试作品",
  titleJa: "テスト作品",
  description: "筛选测试用作品。",
  viewingStatus: "watched",
};

const catalog = [
  { ...base, id: "food-drama", format: "series", medium: "live-action", tags: ["职场", "美食"], listeningDifficulty: "easy" },
  { ...base, id: "fantasy-anime", format: "series", medium: "animation", tags: ["奇幻"], listeningDifficulty: "medium" },
  { ...base, id: "fantasy-anime-film", format: "film", medium: "animation", tags: ["奇幻", "日常"], listeningDifficulty: "medium" },
  { ...base, id: "food-film", format: "film", medium: "live-action", tags: ["美食"] },
];

test("挂载影视清单从配置目录读取，原子替换后会读到新版本", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "curve-media-catalog-"));
  const previous = process.env.CURVE_MEDIA_CONTENT_DIR;
  process.env.CURVE_MEDIA_CONTENT_DIR = directory;
  context.after(() => {
    if (previous === undefined) delete process.env.CURVE_MEDIA_CONTENT_DIR;
    else process.env.CURVE_MEDIA_CONTENT_DIR = previous;
    rmSync(directory, { recursive: true, force: true });
  });

  const file = join(directory, "media-recommendations.json");
  writeFileSync(file, JSON.stringify([catalog[0]]));
  assert.deepEqual(loadMediaRecommendations(), [catalog[0]]);

  const staged = join(directory, "staged.json");
  writeFileSync(staged, JSON.stringify([catalog[1]]));
  renameSync(staged, file);
  assert.deepEqual(loadMediaRecommendations(), [catalog[1]]);
});

test("已配置目录的清单缺失或无效时报错", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "curve-media-invalid-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));

  const file = join(directory, "media-recommendations.json");
  assert.throws(() => loadMediaRecommendations(directory), { code: "ENOENT" });
  writeFileSync(file, "{broken");
  assert.throws(() => loadMediaRecommendations(directory), SyntaxError);
  writeFileSync(file, JSON.stringify([catalog[0], catalog[0]]));
  assert.throws(() => loadMediaRecommendations(directory), /作品标识重复/u);
});

test("影视入口允许动画电影同时归入电影和动漫", () => {
  const works = parseMediaRecommendations(catalog);
  const ids = (category: "all" | "drama" | "film" | "anime") =>
    filterMediaRecommendations(works, { category, tags: [], listeningDifficulty: "all" }).map(({ id }) => id);

  assert.deepEqual(ids("all"), catalog.map(({ id }) => id));
  assert.deepEqual(ids("drama"), ["food-drama"]);
  assert.deepEqual(ids("film"), ["fantasy-anime-film", "food-film"]);
  assert.deepEqual(ids("anime"), ["fantasy-anime", "fantasy-anime-film"]);
});

test("其他可独立筛选并与题材组合，动画形式的其他内容也归入其他", () => {
  const works = parseMediaRecommendations([
    ...catalog,
    { ...base, id: "food-program", format: "other", medium: "live-action", tags: ["美食"] },
    { ...base, id: "animated-ad", format: "other", medium: "animation", tags: ["日常"] },
  ]);
  const ids = (category: "all" | "drama" | "film" | "anime" | "other", tags: ("美食" | "日常")[] = []) =>
    filterMediaRecommendations(works, { category, tags, listeningDifficulty: "all" }).map(({ id }) => id);

  assert.deepEqual(ids("other"), ["food-program", "animated-ad"]);
  assert.deepEqual(ids("other", ["美食"]), ["food-program"]);
  assert.deepEqual(ids("drama"), ["food-drama"]);
  assert.deepEqual(ids("film"), ["fantasy-anime-film", "food-film"]);
  assert.deepEqual(ids("anime"), ["fantasy-anime", "fantasy-anime-film"]);
  assert.equal(ids("all").length, 6);
});

test("《食彩之国》和东京燃气广告合集作为两条已看内容收录", () => {
  const works = filterMediaRecommendations(loadMediaRecommendations(), {
    category: "other", tags: [], listeningDifficulty: "all",
  });
  const byId = new Map(works.map((work) => [work.id, work]));
  assert.equal(byId.get("shokusai-no-oukoku")?.viewingStatus, "watched");
  assert.equal(byId.get("tokyo-gas-commercials")?.viewingStatus, "watched");
});

test("三明治人的短剧可按日常筛选，保留 OBK 的悬念并指向官方频道", () => {
  const works = filterMediaRecommendations(loadMediaRecommendations(), {
    category: "other", tags: ["日常"], listeningDifficulty: "all",
  });
  const work = works.find(entry => entry.id === "sandwichman");
  assert.ok(work);
  assert.match(work.description, /OBK/u);
  assert.doesNotMatch(work.description, /お化け|おばけ|闹鬼/u);
  assert.ok(work.watchLinks?.some(link => link.url === "https://www.youtube.com/channel/UCIPIoslhqBLMrnU3EU1wrlA"));
});

test("影视筛选同时满足入口、全部所选题材和听力难度", () => {
  const works = parseMediaRecommendations(catalog);
  assert.deepEqual(filterMediaRecommendations(works, {
    category: "anime", tags: ["奇幻", "日常"], listeningDifficulty: "medium",
  }).map(({ id }) => id), ["fantasy-anime-film"]);
  assert.deepEqual(filterMediaRecommendations(works, {
    category: "film", tags: ["美食"], listeningDifficulty: "easy",
  }), []);
  assert.deepEqual(filterMediaRecommendations(works, {
    category: "all", tags: ["美食", "职场"], listeningDifficulty: "all",
  }).map(({ id }) => id), ["food-drama"]);
});

test("静态作品清单接受空列表，拒绝重复标识和无效题材", () => {
  assert.deepEqual(parseMediaRecommendations([]), []);
  assert.throws(() => parseMediaRecommendations([catalog[0], catalog[0]]), /id/);
  assert.throws(() => parseMediaRecommendations([{ ...catalog[0], tags: ["未知"] }]), /tags/);
  assert.throws(() => parseMediaRecommendations([{ ...catalog[0], tags: ["职场", "职场"] }]), /tags/);
});

test("科幻、青春和悬疑可独立筛选，科幻悬疑可取交集", () => {
  const works = parseMediaRecommendations([
    { ...catalog[1], id: "sf-mystery", tags: ["科幻", "悬疑"] },
    { ...catalog[1], id: "youth-series", tags: ["青春"] },
    { ...catalog[1], id: "mystery-series", tags: ["悬疑"] },
  ]);
  assert.deepEqual(filterMediaRecommendations(works, {
    category: "anime", tags: ["科幻"], listeningDifficulty: "all",
  }).map(({ id }) => id), ["sf-mystery"]);
  assert.deepEqual(filterMediaRecommendations(works, {
    category: "anime", tags: ["青春"], listeningDifficulty: "all",
  }).map(({ id }) => id), ["youth-series"]);
  assert.deepEqual(filterMediaRecommendations(works, {
    category: "anime", tags: ["悬疑"], listeningDifficulty: "all",
  }).map(({ id }) => id), ["sf-mystery", "mystery-series"]);
  assert.deepEqual(filterMediaRecommendations(works, {
    category: "anime", tags: ["科幻", "悬疑"], listeningDifficulty: "all",
  }).map(({ id }) => id), ["sf-mystery"]);
});

test("科普作品可用独立题材筛选", () => {
  const works = parseMediaRecommendations([
    catalog[1],
    { ...catalog[1], id: "science-education", tags: ["科普"] },
  ]);

  assert.deepEqual(filterMediaRecommendations(works, {
    category: "anime", tags: ["科普"], listeningDifficulty: "all",
  }).map(({ id }) => id), ["science-education"]);
});

test("历史和音乐可单独筛选，音乐可与青春组合", () => {
  const works = parseMediaRecommendations([
    { ...catalog[1], id: "historical-series", tags: ["历史"] },
    { ...catalog[1], id: "music-series", tags: ["音乐"] },
    { ...catalog[1], id: "school-band-series", tags: ["音乐", "青春"] },
  ]);

  assert.deepEqual(filterMediaRecommendations(works, {
    category: "anime", tags: ["历史"], listeningDifficulty: "all",
  }).map(({ id }) => id), ["historical-series"]);
  assert.deepEqual(filterMediaRecommendations(works, {
    category: "anime", tags: ["音乐"], listeningDifficulty: "all",
  }).map(({ id }) => id), ["music-series", "school-band-series"]);
  assert.deepEqual(filterMediaRecommendations(works, {
    category: "anime", tags: ["音乐", "青春"], listeningDifficulty: "all",
  }).map(({ id }) => id), ["school-band-series"]);
});

test("医疗、律政和爱情可按不同媒介筛选", () => {
  const works = parseMediaRecommendations([
    { ...catalog[0], id: "medical-drama", tags: ["医疗", "职场"] },
    { ...catalog[0], id: "legal-drama", tags: ["律政"] },
    { ...catalog[2], id: "animated-romance", tags: ["爱情", "奇幻"] },
    { ...catalog[3], id: "live-action-romance", tags: ["爱情"] },
  ]);

  assert.deepEqual(filterMediaRecommendations(works, {
    category: "drama", tags: ["医疗", "职场"], listeningDifficulty: "all",
  }).map(({ id }) => id), ["medical-drama"]);
  assert.deepEqual(filterMediaRecommendations(works, {
    category: "drama", tags: ["律政"], listeningDifficulty: "all",
  }).map(({ id }) => id), ["legal-drama"]);
  assert.deepEqual(filterMediaRecommendations(works, {
    category: "film", tags: ["爱情"], listeningDifficulty: "all",
  }).map(({ id }) => id), ["animated-romance", "live-action-romance"]);
  assert.deepEqual(filterMediaRecommendations(works, {
    category: "anime", tags: ["爱情"], listeningDifficulty: "all",
  }).map(({ id }) => id), ["animated-romance"]);
});

test("未完整观看的作品需附公开来源，链接使用 HTTPS", () => {
  const unwatched = { ...catalog[0], viewingStatus: "unwatched" };
  assert.throws(() => parseMediaRecommendations([unwatched]), /sources/);
  assert.throws(() => parseMediaRecommendations([{
    ...unwatched, sources: [{ label: "测试来源", url: "javascript:alert(1)" }],
  }]), /url/);

  const sources = [{ label: "测试来源", url: "https://example.com/review" }];
  const [work] = parseMediaRecommendations([{ ...unwatched, sources }]);
  assert.equal(work.viewingStatus, "unwatched");
  assert.deepEqual(work.sources, sources);
});

test("本批影视作品按原版归类，并保留维护者的观看状态", () => {
  const works = loadMediaRecommendations();
  const additions = {
    drama: [
      ["what-did-you-eat-yesterday", "unwatched"],
      ["quartet-2017", "unwatched"],
      ["the-hot-spot", "unwatched"],
      ["unnatural", "watched"],
      ["nagis-long-vacation", "unwatched"],
    ],
    film: [
      ["our-little-sister", "unwatched"],
      ["little-forest-summer-autumn", "unwatched"],
      ["the-great-passage-2013", "unwatched"],
      ["we-made-a-beautiful-bouquet", "unwatched"],
    ],
    anime: [["smoking-behind-the-supermarket-with-you", "watched"]],
  } as const;

  for (const category of ["drama", "film", "anime"] as const) {
    const filtered = filterMediaRecommendations(works, { category, tags: [], listeningDifficulty: "all" });
    for (const [id, viewingStatus] of additions[category]) {
      const work = filtered.find((entry) => entry.id === id);
      assert.ok(work, `${id} 应出现在 ${category} 分类中`);
      assert.equal(work.viewingStatus, viewingStatus, id);
    }
  }
});

test("《舞伎家的料理人》的日剧和动漫各有一条已观看推荐", () => {
  const works = loadMediaRecommendations();
  const title = "舞妓さんちのまかないさん";
  const adaptations = works.filter(({ titleJa }) => titleJa === title);
  assert.equal(adaptations.length, 2);
  for (const [category, id] of [
    ["drama", "the-makanai-2023"],
    ["anime", "kiyo-in-kyoto-2021"],
  ] as const) {
    const matches = filterMediaRecommendations(adaptations, {
      category, tags: ["日常", "美食"], listeningDifficulty: "all",
    });
    assert.deepEqual(matches.map((work) => [work.id, work.viewingStatus]), [[id, "watched"]]);
  }
});
