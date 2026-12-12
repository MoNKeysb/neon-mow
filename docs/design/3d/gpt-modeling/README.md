# 让 ChatGPT 做 3D 建模（玩家用说明）

我们的 3D 模型不是在建模软件里捏出来的，而是一段 JavaScript 程式：用我们定版的「工具包」（石头材质、霓虹线、光核）搭出来。
所以「让 GPT 建模」＝让 GPT 照我们的格式写一个模型档。GPT 看不到画面，所以要靠「模型实验室」网页帮你检查：
贴上 GPT 的程式 → 看它在游戏里的样子 → 自动检查 → 不合格的地方复制回去给 GPT 改。整个过程不需要我们参与。

## 一、要准备的 3 个文件

都在 `docs/design/3d/gpt-modeling/`（电脑上是 `D:\glory\_modellab\docs\design\3d\gpt-modeling\`）：

| 文件 | 做什么用 |
|---|---|
| `brief-for-gpt.md` | 给 GPT 的说明书（英文）：游戏、镜头、模型档格式、能用和不能用的东西、预算、风格 |
| `kit-reference.txt` | 工具包原始码＋几个已通过的模型＋基地台设计稿（约 130 KB，只给 GPT 参考）。内容是 JavaScript，存成 .txt 是因为 iPhone 上传不了 .js 档（同内容的 `kit-reference.js` 给电脑用） |
| `task-cards.md` | 任务卡：这次要 GPT 做什么。每次只贴一张 |

手机上：打开「模型实验室」网页（`model-lab.html`），最上面有「复制给 GPT 的说明」「下载说明档」「下载工具包档」按钮。

## 二、第一次：做基地台（A1 六角台座）

1. 打开 ChatGPT，开**新对话**。选能上传文件、会写程式的模型（越强越好）。
2. 上传两个文件：`brief-for-gpt.md` 和 `kit-reference.txt`。
3. 把下面整段复制，贴进去送出（英文是给 GPT 看的，不用改）：

~~~text
I uploaded two files: brief-for-gpt.md (your instructions as our 3D modeller) and kit-reference.txt (JavaScript source saved as .txt because my phone cannot upload .js: our frozen 3D style kit and approved model files - reference only, do not import it). Read the brief completely first, then the kit file, especially style-frozen.js, hive_queen.js (the style reference) and base_a1_mock.js (your starting point). Then do task card A1 below.
Answer with ONE complete JavaScript file in a single ```js code block (the whole file, nothing omitted), with at most 5 lines before it. I will paste it into our model lab, which renders it with the real kit and checks every rule; I will send you its report.

Card A1 - the player's base: hexagonal pedestal (kind 'base')
What it is: the player's fortress at the bottom centre of the battle screen, below the board. Every scene uses this same base. Enemies march toward it. It is drawn as a 100 pt sprite (8 frames, loop 2.4 s); the model fills about 65 x 70 pt of it and must read as "my fortress, my glowing heart" at that size.
Start from base_a1_mock.js (last file in kit-reference.txt); keep its layout and make the final, better-looking version:
- Hex footprint radius about 1.2 (x width 2.2-2.5 units), total height <= 1.7, origin = ground point under the centre, nothing below y = 0, a hexagon face points at +z.
- Two chiselled stone tiers (body tint '#8fa6aa', mat.body side/top/deep), a feet ring, a top plate.
- 6 pylons on the lower tier corners: 2 front ones lower with pink tips '#ff33aa', back ones taller with cyan-white tips '#d8fcff' (crystal + small glowCore).
- A floating hexagonal diamond core (cyan-white '#e6feff', crystal) with a white glowCore, inside a flat pink ring with 3 beads. Main line colour cyan '#44eeff'; pink only on the front pylons and the ring.
Improve (this is the job):
1. Circuit lines in the queen's language: white-core thin lines on the 3 camera faces (5, 0, 1) of both tiers - a ring along each tier's top edge, a step that wraps each front corner, one centre drop on face 0. About 8-12 runs, each >= 3 pt long on screen, no dashes, nothing on faces 2, 3, 4. Lines 0.02-0.03 off the stone (off), width w 0.03-0.04.
2. Stone: lower tier 2-3 rows of blocks with visible gaps and a little tilt, upper tier 1-2 rows; low saturation, mid-dark (body median luminance 55-120, saturation 0.10-0.40).
3. Silhouette: the core floats clearly above the top plate (gap >= 0.12 units); seen from 54 deg the front pylons must not cover the core or the ring.
4. Animation, 8 frames, seamless: the diamond turns 60 deg, the beads 120 deg round the ring. Optional: the core light pulses 1 -> 1.06 -> 1 with (1 - cos(2 pi k / 8)) / 2. Nothing else moves.
5. Speed: merge static parts with mergeByMaterial(g); keep the movers (diamond, beads, pulsing core) in their own Group: remove it, merge g, add it back.
Contract: export const meta = { id: 'base_a1', kind: 'base', name: 'A1 六角台座', version: 1, frames: { n: 8, what: '<Chinese: what moves>' } }; g.userData = { setFrame, anchors: { core: [x, y, z], base: [0, 0, 0] } }; setFrame(k, raw) for k = 0..8.
Budgets: <= 4000 triangles, one frame bake <= 12 ms, light share 0.15-0.45, every frame inside the sprite with a transparent 2 px border.
~~~

4. GPT 会回一个 ```js 程式块。点程式块右上角的「复制」。
5. 打开「模型实验室」`model-lab.html` → 把程式贴进大框 → 点「预览」→ 点「检查」。
   - 全部绿色「通过」：把整段程式交给统筹（或存成 `base_a1.js` 交给我们），我们放进游戏。
   - 有红色「不通过」：点「复制检查结果」，回到 ChatGPT 同一个对话，贴上并加一句 `Fix these and send the whole file again.`
   - 也可以截图模型实验室的画面一起传给 GPT，让它看到样子（它自己看不到画面）。
6. 重复第 5 步，通常 2–4 轮就能全部通过。

（模型实验室网页还没做好之前：先把 GPT 回的程式整段交给统筹，我们代你检查。）

## 三、第二个任务：冰块格（ICE-1）

基地台已经通过（GPT 第 4 版）。接下来做冰原场景的格子：整个棋盘 5×7 格，每一格都是一块冰。

- **继续用做基地台的那个对话（推荐）**：打开 `send-ice-1-same-chat.txt`，全选、复制，贴给 GPT。里面已经附了任务卡和起点程式，不用再上传任何文件。
- **对话已经很长、或者想开新对话**：先上传 3 个文件：`brief-for-gpt.md`、`kit-reference.txt`（要用新版，里面已经有冰块格的起点程式）、`task-cards.md`。然后贴上 `send-ice-1-new-chat.txt` 的全部内容。
- GPT 回程式以后，照第二节第 4、5 步做：贴进模型实验室，按「预览」和「检查」。格子会铺满整个棋盘显示，最前排是红色的危险排。
- 冰块格特别要看的地方：所有格子都一样；顶面要平（敌人站在上面）；不能像参考图那样做得很高；顶面中间要够暗，范围高亮才看得清楚。

## 四、之后的任务

- 换一张任务卡：在**同一个对话**里贴 `task-cards.md` 里的下一张卡（冰块格、首领场景道具…），GPT 已经读过说明书了。
- 对话太长、GPT 开始忘规则时：开新对话，重新上传两个文件，再贴第一条消息＋任务卡。
- 想改方向（例如「核心改成金色」）：直接用中文或英文跟 GPT 说，最后加 `Send the whole file again.`

## 五、模型实验室会检查什么

| 检查 | 意思 |
|---|---|
| 载入 | 程式能跑，只用了工具包，有 meta 和 build |
| 禁用项 | 没有自己做材质、贴图、灯光，没有乱数、网路、碰网页 |
| 每次一样 | 建两次结果完全一样 |
| 材质白名单 | 只用工具包的材质 |
| 三角面 | 不超过预算（基地台 4000、每格 300、道具 3000、普通敌人 1500…） |
| 尺寸 | 基地台、格子、道具的大小和位置规则（格子顶面在 0、近排前侧面 ≤ 12 点） |
| 动画接缝 | 第 8 帧和第 1 帧接得上，不会跳 |
| 烤图 | 真的用工具包烤得出来，光晕没被切边 |
| 烤图时间 | 每帧 ≤ 8 毫秒（手机上和已通过的模型比） |
| 亮度、饱和度 | 机身不太暗、不太亮、不太鲜艳 |
| 发光比例 | 发光的部分不太少也不太多 |

## 六、GPT 做不好的地方（心里有数）

- 它看不到画面，第一版常常比例怪、线太密或被挡住。靠模型实验室的截图和检查结果来回改。
- 它会想自己写材质或光照（被禁止），检查会抓出来，贴回去让它改就好。
- 细节审美（好不好看）检查不出来，最后还是你看了算。
- 只能做我们工具包能做的造型（方块、柱、宝石、环、线）。软的、有机的造型（布、毛发）做不来。
