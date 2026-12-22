---
version: 1
slug: "design-phase1-index-html"
primary_target: "design/phase1/index.html"
related_targets: ["app/pages/play.vue"]
---

# 阿瓦隆 第一階段設計樣稿（房間設定、桌子、我的角色）

Scope: replacement visual world for the whole Avalon site; phase 1 builds a standalone prototype of three phone screens and the desktop table. Mode: Operate.
Audience: friends around a real table at night, one phone each, Taiwan. Job: set up a room, run the game from the shared table, see one's own role in secret.
Constraints: rules, server logic, secrecy (hold to see, notes stay on the phone) unchanged; boss's past table requirements kept (same table on every phone, real seat order, round or square, tap to pick and refuse over the limit, pick/note toggle above the table, drag stays where dropped, seat numbers unimportant).
Unresolved: font hosting (Google Fonts vs self-host), whether the one-phone pass-around mode adopts the same table, minion art.

## Direction contract
THESIS: The phone is your seat at an automatic mahjong table: one shared felt, a lit centre console that tells the whole table where the game stands, and your role as a tile that stands up facing only you. It refuses the parchment, gold and heraldry "Arthurian fantasy" panel and the generic dark stack of rounded cards.
OWN-WORLD: The felt is a deep table blue that owns the whole screen, close to the slate of the role art; tiles are bone ivory with a bevelled edge, a jade-green back and carved ink in cinnabar, jade and navy; the console is a black lacquer strip with red dot-matrix numerals. Controls are tiles: standing means on and lying flat means off. A thin brass rail marks the table edge.
STORY: Everyone sees the same felt and the same console. The leader taps seats and their tiles slide toward the centre until the console reads full. To see your role you press your tile and it stands up toward you; when you let go it lies back down.
FIRST VIEWPORT: Table screen, phone 390x844. A console strip across the top (quest slots 1-5, rejections, leader) at about 18% of the height; the felt table (round or square) fills the middle 55% with seats as ivory name tiles in real order; a pick/note toggle sits above the table; the action rail at the bottom holds "已選 2／需要 3" and the send tile. Tabs 桌子／我的角色／紀錄 are tiles in a rack at the bottom.
FORM: Automatic mahjong table (電動麻將桌), position 5 of 7 on the grounded list; seed key 401ce72d.
Raises: from the cassette j-card, the role tile has two hard faces and a flip is its only transition. From the star atlas, one reserved ink, amber pencil, is used only for private notes stored on this phone. From the Crouwel specimen, every panel is sized in whole tile modules. From the botanical folio, every role portrait shows at one fixed scale on one fixed ground. From the monochrome marketing canon, every instruction line sits next to the live state it describes. From the variable-font specimen, each screen has one oversized console numeral.
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
