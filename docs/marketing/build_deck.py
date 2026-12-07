"""生成 Curve 产品介绍 PPT。

用法：python docs/marketing/build_deck.py
依赖：python-pptx、qrcode[pil]。logo.png 取自客户端应用图标，qr.png 由脚本生成。截图放在 docs/marketing/screenshots/ 下，文件名见 SHOTS；缺图时画占位框。
页面里的数字来自 docs/product.md 的「当前收录范围」和 content/media-recommendations.json，改动时一并核对。
"""
from pathlib import Path

import qrcode
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.oxml.ns import qn
from pptx.util import Inches, Pt

HERE = Path(__file__).parent
SHOT_DIR = HERE / "screenshots"
OUT = HERE / "curve-intro.pptx"
URL = "https://curve.ku10.com/"

PAPER, SURFACE, INK = RGBColor(0xFA, 0xF8, 0xF4), RGBColor(0xFF, 0xFF, 0xFF), RGBColor(0x1F, 0x23, 0x28)
MUTED, LINE = RGBColor(0x6B, 0x72, 0x80), RGBColor(0xE5, 0xE2, 0xDA)
ACCENT, TINT = RGBColor(0x2F, 0x4B, 0x7C), RGBColor(0xED, 0xF1, 0xF7)
ZH, JA = "Microsoft YaHei", "Yu Mincho"

# 截图文件名 -> 占位说明
SHOTS = {
    "today.png": "今日页",
    "reading-question.png": "读音题\n（显示汉字，键入假名）",
    "progress.png": "进度页\n（分维度掌握）",
    "media.png": "影视推荐页",
}

prs = Presentation()
prs.slide_width, prs.slide_height = Inches(13.333), Inches(7.5)
W = 13.333


def font(run, size, color=INK, bold=False, face=ZH):
    run.font.size, run.font.bold, run.font.color.rgb, run.font.name = Pt(size), bold, color, face
    props = run._r.get_or_add_rPr()
    for tag in ("a:ea", "a:cs"):
        node = props.find(qn(tag))
        if node is None:
            node = props.makeelement(qn(tag), {})
            props.append(node)
        node.set("typeface", face)


def text(slide, x, y, w, h, lines, size=18, color=INK, bold=False, face=ZH, align=PP_ALIGN.LEFT, gap=6,
         anchor=MSO_ANCHOR.TOP, spacing=1.15):
    box = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    frame = box.text_frame
    frame.word_wrap, frame.vertical_anchor = True, anchor
    frame.margin_left = frame.margin_right = frame.margin_top = frame.margin_bottom = 0
    for index, line in enumerate([lines] if isinstance(lines, str) else lines):
        para = frame.paragraphs[0] if index == 0 else frame.add_paragraph()
        para.alignment, para.space_after, para.line_spacing = align, Pt(gap), spacing
        font(para.add_run(), size, color, bold, face)
        para.runs[0].text = line
    return box


def rect(slide, x, y, w, h, fill=SURFACE, line=LINE, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.06, dash=False):
    item = slide.shapes.add_shape(shape, Inches(x), Inches(y), Inches(w), Inches(h))
    if shape == MSO_SHAPE.ROUNDED_RECTANGLE:
        item.adjustments[0] = radius
    item.shadow.inherit = False
    if fill is None:
        item.fill.background()
    else:
        item.fill.solid()
        item.fill.fore_color.rgb = fill
    if line is None:
        item.line.fill.background()
    else:
        item.line.color.rgb, item.line.width = line, Pt(1)
        if dash:
            item.line.dash_style = 4
    return item


def page(title=None, kicker=None):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    slide.background.fill.solid()
    slide.background.fill.fore_color.rgb = PAPER
    if kicker:
        text(slide, 0.9, 0.62, 8, 0.35, kicker, 13, ACCENT, True)
    if title:
        text(slide, 0.9, 0.98, 11.5, 0.9, title, 32, INK, True)
    number = len(prs.slides)
    if number > 1:
        text(slide, 0.9, 6.95, 4, 0.3, "Curve · 面向中文母语者的日语学习", 10, MUTED)
        text(slide, W - 1.9, 6.95, 1, 0.3, f"{number:02d}", 10, MUTED, align=PP_ALIGN.RIGHT)
    return slide


def phone(slide, x, y, shot, h=5.1):
    w = h * 9 / 19.5
    path = SHOT_DIR / shot
    if path.exists():
        rect(slide, x - 0.06, y - 0.06, w + 0.12, h + 0.12, SURFACE, LINE, radius=0.07)
        slide.shapes.add_picture(str(path), Inches(x), Inches(y), Inches(w), Inches(h))
    else:
        rect(slide, x, y, w, h, SURFACE, MUTED, radius=0.08, dash=True)
        text(slide, x, y, w, h, ["截图", *SHOTS[shot].split("\n")], 12, MUTED, align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE)
    return w


def card(slide, x, y, w, h, head, body, head_size=18, body_size=13.5):
    rect(slide, x, y, w, h)
    text(slide, x + 0.3, y + 0.28, w - 0.6, 0.5, head, head_size, INK, True)
    text(slide, x + 0.3, y + 0.28 + head_size / 72 + 0.28, w - 0.6, h - 1.0, body, body_size, MUTED, gap=5, spacing=1.25)


# 1 封面
s = page()
rect(s, 0, 0, 0.28, 7.5, ACCENT, None, MSO_SHAPE.RECTANGLE)
text(s, 0.9, 1.7, 8, 1.2, "Curve", 72, ACCENT, True, "Georgia")
text(s, 0.9, 3.05, 9, 0.7, "面向中文母语者的日语学习骨架", 30, INK, True)
text(s, 0.9, 3.85, 9, 0.5, "从五十音到 N1：学什么、按什么顺序、记没记住、短板在哪里", 18, MUTED)
text(s, 0.9, 5.9, 6, 0.4, "curve.ku10.com　·　邀请试用中", 15, INK)
text(s, 8.6, 1.4, 4, 4.2, "あ", 250, TINT, False, JA, PP_ALIGN.CENTER)

# 2 问题
s = page("自学日语，常在这三个地方走弯路", "为什么做")
for i, (head, body) in enumerate([
    ("资料靠运气", ["教材、词表、语法总结散在各处。", "新手没有判断力，只能看口碑和广告。"]),
    ("看得懂，听不懂", ["中文母语者靠汉字能猜出意思，", "读音和听力却长期跟不上。"]),
    ("打卡很多，能力不清楚", ["连胜和积分给人进步的感觉，", "却说不清自己到底会了什么。"]),
]):
    x = 0.9 + i * 3.95
    text(s, x, 2.35, 1, 0.8, f"0{i + 1}", 34, ACCENT, True, "Georgia")
    card(s, x, 3.15, 3.65, 2.5, head, body, 20, 14)

# 3 定位
s = page("做学习的骨架，不做内容库", "Curve 是什么")
text(s, 0.9, 2.0, 11.4, 0.8, "Curve 负责回答四个问题，并陪你完成整个学习周期的日常复习。", 17, MUTED)
for i, (q, a) in enumerate([
    ("学什么", "按 JLPT 分级整理、\n逐条复核的词汇、\n语法和汉字读音"),
    ("按什么顺序", "从假名、起步课\n到 N5 至 N1，\n可自选学习起点"),
    ("记没记住", "间隔复习，\n在句子里考查，\n遗忘如实显示"),
    ("短板在哪里", "读音、听辨、产出\n分维度记录，\n指出相对薄弱的一项"),
]):
    x = 0.9 + i * 2.95
    rect(s, x, 2.85, 2.7, 2.75)
    text(s, x + 0.28, 3.1, 2.2, 0.5, q, 21, ACCENT, True)
    text(s, x + 0.28, 3.8, 2.2, 1.6, a.split("\n"), 14, INK, gap=4, spacing=1.25)
text(s, 0.9, 5.95, 11.4, 0.5, "大量的真实输入交给站外内容。Curve 不向你承诺“每天二十分钟学好日语”。", 14, MUTED)

# 4 中文母语者
s = page("针对“汉字作弊”设计", "为中文母语者")
pw = phone(s, 0.9, 2.0, "reading-question.png", 4.6)
x0 = 0.9 + pw + 0.7
for i, (head, body) in enumerate([
    ("先考读音，不考“看汉字选中文”", "含汉字的词，主要题型是显示汉字、键入假名。认得字不等于会读。"),
    ("问词义时只给假名", "不让汉字替你作答。起步课里，答出读音后才显示汉字写法。"),
    ("中日同形词单独提醒", "同形同义的词不重复考词义；近义和异义的词指出差别在哪里。"),
    ("利用你已有的优势", "假名的汉字字源、汉字读音的规律，都作为记忆的抓手。"),
]):
    y = 2.0 + i * 1.15
    rect(s, x0, y + 0.08, 0.07, 0.8, ACCENT, None, MSO_SHAPE.RECTANGLE)
    text(s, x0 + 0.3, y, W - x0 - 1.2, 0.4, head, 18, INK, True)
    text(s, x0 + 0.3, y + 0.45, W - x0 - 1.2, 0.5, body, 13.5, MUTED)

# 5 内容范围
s = page("覆盖 N5 至 N1 的绝大部分词汇", "内容范围")
text(s, 0.9, 1.85, 3.6, 1.2, "7,826", 66, ACCENT, True, "Georgia")
text(s, 0.9, 3.3, 3.6, 1.6, ["项词汇内容", "按项目采用的分级参考词表整理，", "逐条对账、逐条复核。"], 14, MUTED, gap=4)
text(s, 0.9, 4.75, 3.6, 1.6, ["N2、N1 默认只学核心词汇，", "选修词汇可以自行开启。", "把时间留给性价比更高的内容。"], 14, INK, gap=4)
rows = [("级别", "参考词表", "已收录", "学习安排"),
        ("N5", "674 个词形", "699 个义项", "本级默认课程"),
        ("N4", "630 个词形", "630 张词卡", "本级默认课程"),
        ("N3", "1,659 个词形", "1,669 张词卡", "本级默认课程"),
        ("N2", "1,778 条", "1,801 张词卡", "核心 807 · 选修 994"),
        ("N1", "3,070 条", "3,027 张词卡", "核心 1,187 · 选修 1,840")]
cols, tx, ty = [1.0, 2.2, 2.2, 2.9], 4.85, 2.05
for r, row in enumerate(rows):
    y = ty + r * 0.62
    if r:
        rect(s, tx, y, sum(cols), 0.01, LINE, None, MSO_SHAPE.RECTANGLE)
    x = tx
    for c, value in enumerate(row):
        head = r == 0
        text(s, x, y + 0.17, cols[c], 0.4, value, 12 if head else 15, MUTED if head else (ACCENT if c == 0 else INK),
             bold=(c == 0 and not head))
        x += cols[c]
text(s, 4.85, 5.95, 7.6, 0.7, ["N2、N1 各 123 个来源语法条目全部有课程落点。数字截至 2026-12-07，",
                                 "N3 及以上目前是文字课程，没有配音。"], 11, MUTED, gap=2)

# 6 学习路径
s = page("从零开始，或者从你的水平开始", "学习路径")
steps = [("平假名", "认读、听辨\n辨音训练"), ("起步课", "短对话\n听写与替换"), ("片假名", "对照平假名\n拼读外来词"),
         ("N5 · N4", "日课与课程\n配已审录音"), ("N3", "文字课程\n读音为主"), ("N2 · N1", "核心词汇与语法\n选修可开启")]
sw = 1.78
for i, (head, body) in enumerate(steps):
    x = 0.9 + i * (sw + 0.17)
    rect(s, x, 2.5, sw, 2.05, TINT if i < 3 else SURFACE)
    text(s, x + 0.2, 2.72, sw - 0.4, 0.4, head, 18, ACCENT, True)
    text(s, x + 0.2, 3.3, sw - 0.4, 1.1, body.split("\n"), 12.5, INK, gap=3)
    if i < len(steps) - 1:
        text(s, x + sw - 0.02, 3.25, 0.22, 0.4, "›", 20, MUTED, align=PP_ALIGN.CENTER)
text(s, 0.9, 4.85, 5.5, 0.4, "入门阶段", 12, MUTED)
text(s, 0.9 + 3 * (sw + 0.17), 4.85, 5.5, 0.4, "分级课程", 12, MUTED)
text(s, 0.9, 5.5, 11.5, 0.9, ["注册时选择学习起点：零基础，或 N5 至 N1 任一级别。选高了可以回头补学低级别，之后也可以在设置里调整起点。",
                               "N3 及以上目前是文字课程，没有配音。"], 14, MUTED, gap=5)

# 7 每天怎么用
s = page("每天打开，做完今天该复习的", "日常使用")
pw = phone(s, W - 0.9 - 5.1 * 9 / 19.5, 1.75, "today.png")
for i, (head, body) in enumerate([
    ("按你设定的时间安排", "你只告诉 Curve 每天愿意花多少分钟，复习和新学的数量由调度算法决定。"),
    ("各级别的复习合在一起", "N5 到 N1 到期的内容进入同一份计划，共用一份时间预算，同一个知识点只排一次。"),
    ("会了的可以跳过", "对课程里的词汇和知识点声明“已完全掌握”，它就退出日常复习，改为长间隔抽查。"),
    ("重要的先学先复习", "N3 及以上的内容标注了重要性，低优先的复习排在后面。"),
]):
    y = 2.05 + i * 1.12
    text(s, 0.9, y, 0.6, 0.5, f"{i + 1}", 24, ACCENT, True, "Georgia")
    text(s, 1.55, y, 7.6, 0.4, head, 18, INK, True)
    text(s, 1.55, y + 0.45, 7.6, 0.5, body, 13.5, MUTED)

# 8 分维度
s = page("会读，不等于听得懂、写得出", "分维度掌握")
pw = phone(s, 0.9, 1.9, "progress.png", 4.8)
x0 = 0.9 + pw + 0.8
text(s, x0, 2.1, W - x0 - 0.9, 1.3, ["一个词的掌握拆成几个维度分别记录，", "每个数字都来自你自己的作答。"], 18, INK, gap=6)
for i, (dim, note) in enumerate([("读音", "看到汉字，能打出假名"), ("听辨", "只听声音，能知道是哪个词"),
                                  ("产出", "给出中文和语境，能写出日语"), ("知义", "看到假名，能知道意思")]):
    y = 3.35 + i * 0.6
    rect(s, x0, y, 1.1, 0.42, TINT, None, radius=0.3)
    text(s, x0, y, 1.1, 0.42, dim, 14, ACCENT, True, align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE)
    text(s, x0 + 1.35, y + 0.06, 6, 0.4, note, 14, INK)
text(s, x0, 5.95, W - x0 - 0.9, 0.6, "进度页在同一批知识点上比较各维度，告诉你哪一项相对落后。", 13.5, MUTED)

# 9 诚实
s = page("不制造成就感，只陈述事实", "产品原则")
for i, (head, color, items) in enumerate([
    ("Curve 没有", MUTED, ["连胜、积分、徽章、排行榜", "“太棒了！”式的鼓励话术", "只涨不跌的进度数字", "“每天二十分钟学好日语”的承诺"]),
    ("Curve 会做", ACCENT, ["掌握度随遗忘下降，如实显示", "答错时说清楚错在哪里", "先让你自己试，再给答案", "提醒你去接触真实的日语内容"]),
]):
    x = 0.9 + i * 5.95
    rect(s, x, 2.15, 5.6, 3.75, SURFACE if i else PAPER)
    text(s, x + 0.4, 2.45, 4.8, 0.5, head, 20, color, True)
    text(s, x + 0.4, 3.2, 4.8, 2.5, [("—　" if i == 0 else "＋　") + item for item in items], 15.5, INK, gap=11)

# 10 内容怎么来
s = page("每一条内容都经过复核", "内容制作")
flow = [("分级参考词表", "社区分级词表\n加语料词频"), ("编写", "讲解、例句、\n练习题"), ("外部逐条复核", "按题号核对正解、\n读法和干扰项"),
        ("录音核对", "N5 人工试听\nN4 双模型听写核对\n存疑的再人工听"), ("入库", "只加载\n审核通过的批次")]
fw = 2.1
for i, (head, body) in enumerate(flow):
    x = 0.9 + i * (fw + 0.26)
    rect(s, x, 2.4, fw, 2.0)
    text(s, x + 0.22, 2.62, fw - 0.44, 0.4, head, 16, ACCENT, True)
    text(s, x + 0.22, 3.2, fw - 0.44, 1.0, body.split("\n"), 12.5, INK, gap=3)
    if i < len(flow) - 1:
        text(s, x + fw + 0.01, 3.1, 0.24, 0.4, "›", 20, MUTED, align=PP_ALIGN.CENTER)
text(s, 0.9, 4.85, 11.5, 1.4, ["初学者没有分辨能力，学习初期听到的错误读音会被当作标准记住。",
                               "所以课程文字入库前逐条复核，录音经过核对才入库。N3 及以上暂时没有配音。",
                               "学习中发现问题，可以在卡片和题目旁直接报告。"], 14.5, MUTED, gap=7)

# 11 走出应用
s = page("记住之后，去看真实的日语", "站外资源")
pw = phone(s, W - 0.9 - 4.8 * 9 / 19.5, 1.9, "media.png", 4.8)
text(s, 0.9, 2.05, 8.3, 0.9, "Curve 帮你记忆和巩固。要听懂、读懂日语，还需要大量接触真实内容。", 17, INK)
card(s, 0.9, 3.05, 4.0, 2.6, "日语影视推荐", ["收录 58 部日剧、电影、动漫等，", "按类型、题材和听力难度筛选，", "附简评。不登录也能看。"], 18, 14)
card(s, 5.15, 3.05, 4.0, 2.6, "五十音图", ["平假名、片假名对照，", "附汉字字源，点击可听单音，", "可打印成一页。"], 18, 14)
text(s, 0.9, 5.95, 8.3, 0.5, "复习完成后和进度页，都会提醒你去看、去听。", 13.5, MUTED)

# 12 结尾
s = page()
rect(s, 0, 0, 0.28, 7.5, ACCENT, None, MSO_SHAPE.RECTANGLE)
s.shapes.add_picture(str(HERE / "logo.png"), Inches(0.9), Inches(1.15), Inches(1.0), Inches(1.0))
text(s, 2.1, 1.22, 5, 0.9, "Curve", 44, ACCENT, True, "Georgia")
text(s, 0.9, 2.75, 7.2, 0.9, "现在是邀请试用阶段", 34, INK, True)
text(s, 0.9, 3.8, 7.2, 1.6, ["手机浏览器或微信里直接打开，不用安装。", "欢迎不同水平的学习者参加，",
                            "尤其欢迎你告诉我们哪里有错。"], 17, MUTED, gap=7)
text(s, 0.9, 5.55, 7, 0.6, URL.removeprefix("https://").rstrip("/"), 28, ACCENT, True, "Georgia")
text(s, 0.9, 6.25, 7, 0.4, "注册需要邀请码", 14, MUTED)
code = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_M, box_size=20, border=2)
code.add_data(URL)
code.make(fit=True)
qr_path = HERE / "qr.png"
code.make_image(fill_color="#1f2328", back_color="white").save(qr_path)
rect(s, 8.75, 1.75, 3.5, 3.5, SURFACE, LINE, radius=0.05)
s.shapes.add_picture(str(qr_path), Inches(8.95), Inches(1.95), Inches(3.1), Inches(3.1))
text(s, 8.75, 5.45, 3.5, 0.4, "扫码打开 Curve", 15, INK, align=PP_ALIGN.CENTER)

prs.save(OUT)
print(f"saved {OUT} ({len(prs.slides)} slides)")
