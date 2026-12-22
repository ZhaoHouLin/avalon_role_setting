---
name: 阿瓦隆
description: 不需要主持人的阿瓦隆；每支手機是電動麻將桌上的一個座位。
colors:
  felt: "#1b3850"
  felt-deep: "#12283a"
  felt-top: "#224763"
  felt-centre: "#28526f"
  felt-centre-edge: "#1f435c"
  felt-ink: "#e8eef3"
  felt-soft: "#a8bccb"
  rail: "#b38f59"
  rail-soft: "#7d6744"
  rack-wood: "#3a2c1d"
  rack-wood-deep: "#2a2015"
  bone: "#efe6d2"
  bone-shade: "#dccfb3"
  bone-ink: "#5f574a"
  jade: "#2d775c"
  jade-deep: "#1d5641"
  jade-ink: "#1f6a4e"
  cinnabar: "#b3302a"
  navy-ink: "#1f3567"
  tile-flat: "#183a30"
  tile-flat-deep: "#12302a"
  tile-flat-ink: "#9fbfb2"
  lacquer: "#0d0e0f"
  lacquer-edge: "#26282a"
  lacquer-ink: "#b7b3ab"
  led: "#ff4b38"
  led-off: "#3b1713"
  warn-ink: "#ffb4a8"
  pencil: "#f2ab3c"
typography:
  numeral:
    fontFamily: "Doto, ui-monospace, monospace"
    fontSize: "48px"
    fontWeight: 900
    lineHeight: 0.8
    letterSpacing: "0.04em"
    fontFeature: "tnum"
  display:
    fontFamily: "LXGW WenKai TC, Kaiti TC, DFKai-SB, serif"
    fontSize: "30px"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "0.02em"
  headline:
    fontFamily: "LXGW WenKai TC, Kaiti TC, DFKai-SB, serif"
    fontSize: "24px"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "0.02em"
  title:
    fontFamily: "LXGW WenKai TC, Kaiti TC, DFKai-SB, serif"
    fontSize: "17px"
    fontWeight: 700
    lineHeight: 1
  body:
    fontFamily: "Noto Sans TC, PingFang TC, Microsoft JhengHei, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.6
  body-small:
    fontFamily: "Noto Sans TC, PingFang TC, Microsoft JhengHei, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "LXGW WenKai TC, Kaiti TC, DFKai-SB, serif"
    fontSize: "12px"
    fontWeight: 700
    lineHeight: 1
  note:
    fontFamily: "LXGW WenKai TC, Kaiti TC, DFKai-SB, serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1
rounded:
  chip: "3px"
  ink-box: "4px"
  slot: "5px"
  panel: "6px"
  tile: "7px"
  tray: "10px"
  role-tile: "12px"
  table-square: "14px"
  round: "50%"
spacing:
  half: "4px"
  u: "8px"
  u-1-5: "12px"
  u-2: "16px"
  u-3: "24px"
  u-4: "32px"
components:
  tile-button:
    backgroundColor: "{colors.bone}"
    textColor: "{colors.lacquer}"
    typography: "{typography.title}"
    rounded: "{rounded.tile}"
    padding: "0 20px"
    height: "48px"
  tile-button-go:
    backgroundColor: "{colors.bone}"
    textColor: "{colors.jade-ink}"
    typography: "{typography.title}"
    rounded: "{rounded.tile}"
    padding: "0 20px"
    height: "48px"
  tile-flat:
    backgroundColor: "{colors.tile-flat}"
    textColor: "{colors.tile-flat-ink}"
    rounded: "{rounded.tile}"
  seat-tile:
    backgroundColor: "{colors.bone}"
    textColor: "{colors.navy-ink}"
    rounded: "{rounded.tile}"
    width: "70px"
    height: "40px"
  chip:
    backgroundColor: "{colors.bone}"
    textColor: "{colors.navy-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.chip}"
    padding: "3px 5px 4px"
  pencil-note:
    textColor: "{colors.pencil}"
    typography: "{typography.note}"
    rounded: "{rounded.chip}"
    padding: "2px 5px"
  console:
    backgroundColor: "{colors.lacquer}"
    textColor: "{colors.lacquer-ink}"
    padding: "10px 16px 12px"
  table-panel:
    backgroundColor: "{colors.lacquer}"
    textColor: "{colors.led}"
    rounded: "{rounded.panel}"
    padding: "8px 14px 9px"
  quest-slot:
    textColor: "{colors.lacquer-ink}"
    rounded: "{rounded.slot}"
    width: "30px"
    height: "40px"
  rack:
    backgroundColor: "{colors.rack-wood}"
    padding: "10px 14px"
  pick-bar:
    textColor: "{colors.felt-soft}"
    rounded: "{rounded.tray}"
    padding: "8px 10px 8px 14px"
  role-tile:
    backgroundColor: "{colors.bone}"
    textColor: "{colors.lacquer}"
    rounded: "{rounded.role-tile}"
    width: "320px"
---

# Design System: 阿瓦隆

## Overview

**Creative North Star: "電動麻將桌"**

每支手機就是一張電動麻將桌上的一個座位。整個畫面是一塊深藍桌布，桌布正中、畫面頂端各有一塊黑漆面板，用紅色點陣數字告訴全桌現在打到哪裡；所有能按的東西都是骨白色的麻將牌，立著是開、躺平是關；自己的角色是一張只朝自己立起來的牌。這個世界拒絕羊皮紙、金色、紋章那一套「亞瑟王奇幻」面板，也拒絕一般暗色網站的一疊圓角卡片。

密度偏低、物件偏大：一個畫面只有一張桌子和一個大數字，說明文字永遠貼在它描述的即時狀態旁邊。材質是實物的：桌布有細微雜訊和中央亮、四周暗的光；牌有一層玉綠色的厚度露在底邊；黃銅細邊框住桌緣和木頭牌架。動作只有兩種語法：牌被按下去會變薄、下沉；被選中的座位牌往桌心滑、變厚、影子加深。角色牌只有正反兩面，翻起來是唯一的轉場。

這份系統在第一階段樣稿（`design/phase1/`）落地，第二階段要搬進 Nuxt 正式站；目前 `app/assets/css/main.css` 仍是舊外觀，不屬於這份系統。

**Key Characteristics:**
- 深藍桌布佔滿整個畫面，不另做卡片底。
- 控制項就是麻將牌：立起＝開、躺平＝關。
- 黑漆面板＋紅色點陣數字只用來顯示全桌共同的局勢。
- 刻字三色：硃砂、玉綠、藏青，只出現在骨白牌面上。
- 琥珀色鉛筆只屬於存在這支手機上的私人筆記。
- 每個畫面只有一個超大的點陣數字。

## Colors

一塊深藍桌布、骨白牌面配三色刻字、黑漆面板配一盞紅燈，外加一支只寫私人筆記的琥珀鉛筆。

### Primary
- **桌布深藍**（felt）：整個畫面的底，也是 `theme-color`。上面疊一層 fractal noise 和由中心（felt-top）往四周（felt-deep）變暗的放射漸層，讓它讀起來像一塊被燈照著的布，而不是平塗色塊。桌子本身用更亮的 felt-centre → felt-centre-edge 放射漸層，跟周圍分開。
- **骨白牌面**（bone → bone-shade 由上往下漸層）：所有可按的牌、座位牌、籌碼、角色牌正面。自己的座位牌用更亮的象牙色（#fff8e8 → #efe2c4）區分。

### Secondary
- **玉綠**（jade、jade-deep）：牌的厚度層（露在牌底邊的那一條）與牌背、角色牌背。
- **黑漆**（lacquer、lacquer-edge）：頂端局勢面板、桌心面板、角色牌上的「你掌握的資訊」框、設定頁總結條。面板永遠是 lacquer-edge 到 lacquer 的上亮下暗漸層，底下一條 rail-soft 黃銅線。
- **黃銅**（rail、rail-soft）：桌緣 3px 邊、牌架上緣、面板下緣、焦點框、選取色、捲軸。

### Tertiary
- **紅色點陣燈**（led、led-off）：只用在黑漆面板上的數字和燈號（任務人數、組隊 2／3、否決燈、房碼、目前的任務格）。led-off 是熄掉的否決燈。
- **琥珀鉛筆**（pencil）：私人筆記的字、筆記選單的虛線框、筆記選項被選中時的外框。

### Neutral
- **刻字三色**：硃砂（cinnabar）＝反對、失敗、邪惡陣營、隊長；玉綠刻字（jade-ink）＝贊成、成功、被選上、送出；藏青（navy-ink）＝座位名、正義陣營、湖中女神。三色只刻在骨白面上；到了深色底上改用提亮版（正義 #a9c2ff、邪惡 #ff9a8e，只出現在設定總結條）。
- **躺平牌**（tile-flat → tile-flat-deep，字 tile-flat-ink）：關掉、沒選、沒按下的牌，深綠平面加 18% 透明的細內框。
- **桌布文字**（felt-ink 主文、felt-soft 次要說明）；**黑漆文字**（lacquer-ink，另有 #c9c5bd、#9d9a94 兩級）；**骨白面上的說明字**（bone-ink、#3e392f、#4e473c）。
- **警示字**（warn-ink）：超過人數、設定有問題時，出現在深色底上。
- **牌架木頭**（rack-wood → rack-wood-deep）：底部分頁牌架、設定頁角色牌架。

### Named Rules
**The Reserved Pencil Rule.** 琥珀色只給「只存在這支手機上的私人筆記」。任何共同畫面的強調、狀態或裝飾都不准用它。

**The Lit Console Rule.** 紅色點陣燈只亮在黑漆面板上，只顯示全桌共同的數字。桌布上、牌面上不出現 led 紅；要表達「反對／失敗」用刻字的硃砂。

**The Carved Ink Rule.** 硃砂、玉綠、藏青是刻在牌上的墨，只出現在骨白面上，而且一定搭文字（贊成、反對、亞瑟陣營……），不靠顏色單獨表意。

## Typography

**Display Font:** LXGW WenKai TC（霞鶩文楷，退路 Kaiti TC、DFKai-SB、serif）
**Body Font:** Noto Sans TC（退路 PingFang TC、Microsoft JhengHei、sans-serif）
**Label/Mono Font:** Doto（點陣字，退路 ui-monospace），只用於面板數字

**Character:** 楷書是刻在牌上的字：所有牌面、標題、籌碼都用它，帶手寫的溫度；黑體只負責說明句；點陣字是電動桌面板上的 LED，只出現在數字上。三種字各有固定的材質，不互換。

### Hierarchy
- **Numeral**（Doto 900，48px，行高 .8，等寬數字；桌機 76px）：每個畫面唯一的超大數字，在頂端面板。桌心面板與已選人數用 30px，房碼 15px，設定總結 20px。
- **Display**（文楷 700，30px）：角色牌上的角色名。
- **Headline**（文楷 700，24px，字距 .02em，`text-wrap: balance`）：每頁的動作標題（「選 3 人出任務」）；按住看牌頁 26px、設定頁分段 22px、紀錄 20px。
- **Title**（文楷 700，17px，行高 1）：牌按鈕、品牌字（字距 .12em）、角色牌架上的角色名（18px）、座位名（16px，桌機 18px）。
- **Body**（Noto Sans TC 400，15px，行高 1.6）：全站基準。
- **Body small**（13～14px，行高 1.5）：桌子下方的說明、面板上的局勢句、選項說明。
- **Label**（文楷 700，12px）：座位底下的籌碼（贊成、反對、隊長、你）；座位牌裡的「出任務」11px、字距 .1em。
- **Note**（文楷 400，14px，旋轉 -4°）：鉛筆筆記。

### Named Rules
**The Three Materials Rule.** 楷書＝刻在牌上的字，黑體＝說明，點陣＝LED 數字。牌面上不出現黑體標題，說明句不用楷書，點陣字不拿來排文字句子（房碼這類代號除外）。

**The One Numeral Rule.** 每個畫面只有一個超大點陣數字，其他數字都比它小一級以上。

## Layout

手機優先、單欄：最大寬度 480px，`100dvh` 三列格線（頂端面板／可捲動的主內容／底部牌架）。主內容內距 16px 左右、底部 24px。間距以 8px 為一個模組（`--u`），實際用到 4、8、12、16、24、32px；面板和牌都以整數牌模組來定尺寸。

桌子區用固定比例的盒子（手機 310:365、桌機 620:520），桌布內縮 10%／13%，座位以百分比座標絕對定位、照現實座位順序排，選中時往桌心位移。動作標題列和送出列（dock）分別黏在捲動區頂端與底端，送出列是 felt-deep 底加一條 35% 黃銅細線。

1024px 以上改成「整張桌子一次看完」：底部牌架隱藏，三頁並排成 `1fr / 360px / 300px` 三欄（桌子最大 620px 置中、我的角色、紀錄），欄距 32px，紀錄欄左側一條 35% 黃銅細線。頂端面板改成三欄橫排，大數字放大到 76px。

## Elevation & Depth

深度靠實物的厚度和投影，不靠浮起來的卡片。每張牌底邊有一條玉綠厚度層（`--thick`，可動畫的自訂屬性），加一個柔和的下投影；牌越「立」，厚度越大、影子越深。躺平的牌厚度為 0、往下沉 3px、改用內框。黑漆面板以上亮下暗的漸層和投影壓在桌布上。

### Shadow Vocabulary
- **牌的靜止影**（`box-shadow: 0 6px 10px rgb(0 0 0 / .35)`）：所有立著的牌。
- **選中的牌**（`box-shadow: 0 10px 16px rgb(0 0 0 / .45)`，厚度 8px）：被選上出任務的座位牌。
- **角色牌蓋著**（`box-shadow: 0 18px 26px rgb(0 0 0 / .45)`，厚度 12px，`perspective(900px) rotateX(18deg)`）：躺在桌上等你按住的角色牌。
- **面板影**（`box-shadow: 0 6px 14px rgb(0 0 0 / .35)`）：頂端黑漆面板壓在桌布上。
- **桌子**（`box-shadow: inset 0 0 0 6px rgb(0 0 0 / .18), 0 10px 24px rgb(0 0 0 / .35)`）：桌布內圈暗邊加整張桌子的落影。
- **籌碼**（`box-shadow: 0 2px 3px rgb(0 0 0 / .3)`）：座位底下的小籌碼。
- **躺平牌內框**（`box-shadow: inset 0 0 0 1px rgb(159 191 178 / .18)`）：關掉的牌，沒有落影。

### Named Rules
**The Standing Means On Rule.** 開／選中＝牌立著（骨白、有厚度、有影子）；關／沒選＝牌躺平（深綠、厚度 0、下沉 3px、只有內框）。所有切換、分頁、選項都照這個語法，不另做勾選框或底色高亮。

**The Thickness Is Depth Rule.** 層次只用牌的厚度和柔和投影表達；不用硬邊位移影，不用發光。

## Shapes

形狀語言是麻將牌：小圓角的長方塊。牌 7px、籌碼 3px、陣營標示框 4px、任務格 5px、面板 6px、托盤（送出列、筆記選單、牌架）10px、角色牌 12px。桌子只有兩種形狀：正圓（50%）或 14px 圓角方桌，由房主選，外圈一律 3px 黃銅邊。未完成的任務格是 1px 虛線框，完成後變成一張小牌；目前的任務格是 1px led 紅框。

## Components

### 牌按鈕（Buttons）
實體、厚實、按下去會沉。
- **Shape:** 7px 圓角，底邊 5px 玉綠厚度層。
- **Primary:** 骨白漸層面、黑漆色文楷 17px 粗體，最小高度 48px，左右 20px。
- **Go（送出、開始）:** 同上，字改玉綠刻字。
- **Active:** 往下 3px、厚度縮成 2px；轉場 .22s `cubic-bezier(.16, 1, .3, 1)`，同時動 transform、影子和厚度。
- **Focus:** 2px 黃銅外框、外移 3px。
- **Disabled:** 透明度 .55、游標 not-allowed。
- **Off（躺平）:** 見躺平牌。

### 籌碼（Chips）
- **Style:** 骨白底、文楷 12px 粗體、3px 圓角、小落影，排在座位牌下方。
- **State:** 贊成＝玉綠刻字、反對與隊長＝硃砂、湖中女神＝藏青、你＝黑漆色。

### 座位牌（Signature）
骨白名字牌，70px 寬（桌機 84px）、最小高 40px，藏青文楷 16px。點一下就選／取消；選中時牌往桌心滑（.26s 同一條緩動）、厚度 8px、字變玉綠，牌內加一行「出任務」小字。超過人數時牌左右抖一下（.32s）拒絕。自己的座位用更亮的象牙面。

### 黑漆面板（Console / Table panel）
畫面頂端的局勢條：品牌字＋房碼、任務格 1～5、超大點陣人數、五顆否決燈、隊長與湖中女神、上一輪投票結果。桌心面板同材質，顯示「組隊 2／3」與「還差 1 人」，滿了小字轉 led 紅。

### 分頁牌架（Navigation）
底部木頭牌架，三張等寬牌（桌子／我的角色／紀錄），目前分頁是立起的骨白牌（藏青文楷 16px），其他是躺平牌；上緣 2px 黃銅線，下方留安全區。桌機隱藏，三頁並排。

### 送出列與筆記選單（Cards / Containers）
- **送出列:** 10px 圓角、55% 黑漆底、45% 黃銅細框，左邊「已選 2／需要 3」（30px 點陣數字），右邊 Go 牌。
- **筆記選單:** 黑漆底、10px 圓角、1px 琥珀虛線框，標題用琥珀文楷 18px 細體；選中的選項是 2px 琥珀外框。

### 角色牌（Signature）
最寬 320px、12px 圓角，從底邊立起。蓋著時是玉綠牌背（`public/roles/sealed.svg`：玉綠漸層、菱格紋、骨白雙圈），往後傾 18°。按住時 .26s 立起（rotateX 70°→0），正面依序是：陣營刻字框（1.5px 同色邊，亞瑟陣營藏青、邪惡硃砂）＋玩家名、固定比例 292:300 的角色圖（#2b3542 底、物件位置 50% 14%）、30px 角色名、說明、黑漆「你掌握的資訊」框。放開就躺回去。所有角色圖用同一個尺寸、同一種底；「莫德雷德的爪牙」暫用 `public/roles/minion.svg` 占位。

### 設定頁的選擇牌
桌形二選一（74px 桌形縮圖）、角色牌架（三欄木頭托盤，每張牌寫角色名＋陣營小字）、整列規則選項，全部照立起／躺平語法。底部總結條沿用黑漆面板材質。

## Do's and Don'ts

### Do:
- **Do** 讓桌布（felt 加雜訊與放射漸層）佔滿整個畫面，內容直接放在桌布上。
- **Do** 所有可切換的控制項都做成牌：開＝立起的骨白牌，關＝躺平的深綠牌（厚度 0、下沉 3px）。
- **Do** 共同局勢的數字放進黑漆面板、用紅色點陣字；每個畫面只有一個超大數字（手機 48px、桌機 76px）。
- **Do** 刻字顏色一律搭文字：贊成／反對、亞瑟陣營／邪惡陣營。
- **Do** 把說明句放在它描述的即時狀態旁邊（面板上的投票結果、桌子下的操作說明）。
- **Do** 牌的動作用 .22～.26s `cubic-bezier(.16, 1, .3, 1)`，並尊重 `prefers-reduced-motion`（全部關掉）。
- **Do** 所有角色圖用同一個比例和底色顯示。

### Don't:
- **Don't** 用羊皮紙、金色、紋章那類「亞瑟王奇幻」面板。
- **Don't** 用一疊暗色圓角卡片組版面。
- **Don't** 在私人筆記以外的地方用琥珀色。
- **Don't** 在黑漆面板以外的地方用 led 紅。
- **Don't** 用硬邊位移影或發光表達層次；深度只來自牌的厚度和柔和投影。
- **Don't** 讓蓋著的角色牌、畫面顏色或版面透露陣營；陣營色只在角色牌立起時出現。
