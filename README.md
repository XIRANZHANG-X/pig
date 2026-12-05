# 泥潭农场 🐷

一款 2–4 人在线对战的小卡牌游戏。每位玩家经营一座养猪农场，一边想办法把自己的猪弄得满身是泥，一边给对手的猪泼冷水、刷干净。谁先让自家的猪全都变成脏猪，谁就赢。

**在线游玩：** https://pig-285750882391.asia-southeast1.run.app

![四人对局中的 3D 农场、小猪和猪棚](docs/images/gameplay.jpg)

小猪会随出牌变脏、洗净或换装。猪棚也会显示围栏、避雷针和被雷击后的焦痕。

## 怎么开始

1. 打开网页，起一个昵称。
2. 一个人创建房间，把 4 位房间码（或邀请链接）发给朋友。
3. 2–4 人到齐后，房主点「开始游戏」。
4. 开局大家掷骰子，点数最大的人先出牌，之后顺时针轮流。

![四位玩家掷骰子决定先手](docs/images/dice.jpg)

## 玩法

- 2 人每人 5 只猪，3 人每人 4 只，4 人每人 3 只，开局都是干净的。
- 每人手里 3 张牌。轮到你时，打出一张牌，或者弃掉一张，然后补一张。
- 先让自己所有的猪都变脏的人获胜。

每局开始前，游戏会按这一桌选的模式和扩展，弹出对应的规则说明：

<p>
  <img src="docs/images/rules-start.jpg" alt="开局规则说明" width="49%">
  <img src="docs/images/rules-cards.jpg" alt="规则说明里的卡牌一览" width="49%">
</p>

### 卡牌

| | 卡牌 | 作用 |
|---|---|---|
| <img src="public/cards/mud.jpg" width="60"> | 泥巴 | 把自己的一只干净猪弄脏 |
| <img src="public/cards/rain.jpg" width="60"> | 下雨 | 场上所有没进猪圈的脏猪都被冲干净 |
| <img src="public/cards/barn.jpg" width="60"> | 猪圈 | 给自己的猪盖个圈，挡雨 |
| <img src="public/cards/lightning.jpg" width="60"> | 闪电 | 劈掉对手的一个猪圈 |
| <img src="public/cards/rod.jpg" width="60"> | 避雷针 | 装在自己的猪圈上，从此不怕闪电 |
| <img src="public/cards/farmer.jpg" width="60"> | 农夫刷猪 | 把对手的一只脏猪刷干净 |
| <img src="public/cards/lock.jpg" width="60"> | 钉死圈门 | 钉死自己脏猪的圈门，农夫再也进不来 |

## 扩展「小猪选美」

开房时可以加入扩展，每人固定 3 只猪，多了三种牌：

| | 卡牌 | 作用 |
|---|---|---|
| <img src="public/cards/pretty.jpg" width="60"> | 美美猪 | 给任意一只猪穿上漂亮衣服，雨和泥都弄不脏它 |
| <img src="public/cards/escape.jpg" width="60"> | 溜之大吉 | 让场上一只美美猪脱掉衣服 |
| <img src="public/cards/luckybird.jpg" width="60"> | 幸运鸟 | 把手里剩下的牌一口气全部打出 |

加入扩展后，自家的猪**全是脏猪**或**全是美美猪**，都算获胜。

## 其他模式

- **闪电变体**：每人手牌 4 张，节奏更快。
- **锦标赛**（需要扩展）：连打几局，按赢法计分，总分最高的人夺冠。

## 致谢

游戏规则来自 KOSMOS 出版的桌游《Drecksau》（脏小猪）及其扩展《sauschön》（小猪选美），原作者 Frank Bebenroth。本项目是粉丝向的线上改编，与 KOSMOS 无关；卡面插画为团队原创。

## 许可证

[MIT](LICENSE)
