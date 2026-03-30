const { ccclass, property } = cc._decorator;

@ccclass
export default class Game extends cc.Component {

    @property(cc.Node)
    boardNode: cc.Node = null;

    @property(cc.Label)
    scoreLabel: cc.Label = null;
    @property(cc.Label)
    scoreMaxLabel: cc.Label = null;

    @property(cc.Label)
    movesLabel: cc.Label = null;

    @property
    moves: number = 20;

    @property
    targetScore: number = 1000;

    @property(cc.Node)
    resultPopup: cc.Node = null;

    @property(cc.Label)
    resultLabel: cc.Label = null;

    /**
     * Опционально: label для подсказки "бустер активен".
     * В сцене может отсутствовать — тогда подсветка будет только на поле.
     */
    @property(cc.Label)
    boosterModeLabel: cc.Label = null;

    /**
     * UI: кнопки бустеров из сцены.
     * Внутри каждой кнопки должен быть child sprite/Node с именем `icon`.
     */
    @property(cc.Node)
    boosterBombButtonNode: cc.Node = null;

    @property(cc.Node)
    boosterTeleportButtonNode: cc.Node = null;

    @property(cc.Label)
    boosterBombCountTxt: cc.Label = null;

    @property(cc.Label)
    boosterTeleportCountTxt: cc.Label = null;

    @property
    initialBoosterBombCount: number = 3;

    @property
    initialBoosterTeleportCount: number = 3;

    /** Стартовый попап до первого запуска раунда. Назначьте корень попапа; кнопка «Играть» должна вызывать `startGame`. */
    @property(cc.Node)
    startPopup: cc.Node = null;

    score: number = 0;
    private board: any = null;
    private isGameOver: boolean = false;
    private _gameStarted = false;

    private boosterUiMode: "none" | "bomb" | "teleport" = "none";
    private boosterBombIcon: cc.Node | null = null;
    private boosterTeleportIcon: cc.Node | null = null;
    private _bombIconPulseTween: any = null;
    private _teleportIconPulseTween: any = null;

    private boosterBombCount: number = 0;
    private boosterTeleportCount: number = 0;

    start() {
        this.board = this.boardNode.getComponent("Board");
        this.updateUI();
        this.initBoosterIcons();
        this.initBoosterCounts();
        this.boosterUiMode = "none";
        this.updateBoosterLabel("none");
        this.syncBoosterIconPulse();

        if (this.startPopup) {
            if (this.boardNode) {
                this.boardNode.active = false;
            }
            this.playStartPopupAppearTween();
        } else {
            this.startGame();
        }
    }

    /**
     * Запуск игры (повесьте на кнопку стартового попапа: Click Events → Game → startGame).
     * Скрывает попап, показывает поле и инициализирует доску.
     */
    startGame() {
        if (this._gameStarted || this.isGameOver) return;
        this._gameStarted = true;

        if (this.startPopup) {
            this.stopTweensRecursive(this.startPopup);
            this.startPopup.active = false;
        }
        if (this.boardNode) {
            this.boardNode.active = true;
        }

        Promise.resolve(this.board.init(this)).catch((e) => cc.error(e));
    }

    private stopTweensRecursive(node: cc.Node) {
        if (!node) return;
        cc.Tween.stopAllByTarget(node);
        for (let i = 0; i < node.children.length; i++) {
            this.stopTweensRecursive(node.children[i]);
        }
    }

    private initBoosterIcons() {
        // Fallback: если в инспекторе не назначили ноды кнопок,
        // попробуем найти их по именам из сцены.
        const searchRoot: cc.Node | null = this.node && this.node.parent ? this.node.parent : this.node;

        const findChildByNameDeep = (root: cc.Node | null, name: string): cc.Node | null => {
            if (!root) return null;
            const direct = root.getChildByName(name);
            if (direct) return direct;
            for (let i = 0; i < root.children.length; i++) {
                const hit = findChildByNameDeep(root.children[i], name);
                if (hit) return hit;
            }
            return null;
        };

        const resolveIcon = (buttonNode: cc.Node | null): cc.Node | null => {
            return findChildByNameDeep(buttonNode, "icon");
        };

        if (!this.boosterBombButtonNode) {
            this.boosterBombButtonNode = findChildByNameDeep(searchRoot, "buster_r");
        }
        if (!this.boosterTeleportButtonNode) {
            this.boosterTeleportButtonNode = findChildByNameDeep(searchRoot, "buster_l");
        }

        this.boosterBombIcon = resolveIcon(this.boosterBombButtonNode);
        this.boosterTeleportIcon = resolveIcon(this.boosterTeleportButtonNode);
    }

    private initBoosterCounts() {
        const parseLabelInt = (lbl: cc.Label | null): number | null => {
            if (!lbl) return null;
            const raw = (lbl.string || "").trim();
            if (!raw) return null;
            const n = parseInt(raw, 10);
            return Number.isFinite(n) ? n : null;
        };

        // Fallback: если лейблы не назначены — ищем child `txt` внутри кнопок.
        const findTxtLabel = (buttonNode: cc.Node | null): cc.Label | null => {
            if (!buttonNode) return null;
            const txt = buttonNode.getChildByName("txt");
            if (!txt) return null;
            const lbl = txt.getComponent(cc.Label);
            return lbl || null;
        };

        if (!this.boosterBombCountTxt) this.boosterBombCountTxt = findTxtLabel(this.boosterBombButtonNode);
        if (!this.boosterTeleportCountTxt) this.boosterTeleportCountTxt = findTxtLabel(this.boosterTeleportButtonNode);

        const bombFromScene = parseLabelInt(this.boosterBombCountTxt);
        const teleportFromScene = parseLabelInt(this.boosterTeleportCountTxt);

        this.boosterBombCount =
            bombFromScene != null ? bombFromScene : Math.max(0, this.initialBoosterBombCount);
        this.boosterTeleportCount =
            teleportFromScene != null ? teleportFromScene : Math.max(0, this.initialBoosterTeleportCount);

        this.syncBoosterCountsUI();
    }

    private syncBoosterCountsUI() {
        if (this.boosterBombCountTxt) this.boosterBombCountTxt.string = this.boosterBombCount.toString();
        if (this.boosterTeleportCountTxt)
            this.boosterTeleportCountTxt.string = this.boosterTeleportCount.toString();

        // Полупрозрачность кнопок при 0.
        if (this.boosterBombButtonNode) this.boosterBombButtonNode.opacity = this.boosterBombCount > 0 ? 255 : 120;
        if (this.boosterTeleportButtonNode)
            this.boosterTeleportButtonNode.opacity = this.boosterTeleportCount > 0 ? 255 : 120;
    }

    consumeBooster(type: "bomb" | "teleport") {
        if (type === "bomb") {
            if (this.boosterBombCount <= 0) return false;
            this.boosterBombCount--;
            this.syncBoosterCountsUI();
            return true;
        }

        if (this.boosterTeleportCount <= 0) return false;
        this.boosterTeleportCount--;
        this.syncBoosterCountsUI();
        return true;
    }

    /**
     * Показ стартового попапа: затемнение (узел DarkBg, как у результата) + панель Panel или корень попапа.
     */
    private playStartPopupAppearTween() {
        if (!this.startPopup) return;

        this.startPopup.active = true;
        const root = this.startPopup;
        this.stopTweensRecursive(root);

        const darkBg = root.getChildByName("DarkBg");
        if (darkBg) {
            darkBg.opacity = 0;
            cc.tween(darkBg).to(0.25, { opacity: 150 }).start();
        }

        let panel = root.getChildByName("Panel");
        if (!panel) {
            for (let i = 0; i < root.children.length; i++) {
                const c = root.children[i];
                if (c.name !== "DarkBg") {
                    panel = c;
                    break;
                }
            }
        }
        if (!panel) {
            panel = root;
        }

        panel.scale = 0.5;
        panel.opacity = 0;
        cc.tween(panel)
            .to(0.25, { scale: 1.1, opacity: 255 }, { easing: "backOut" })
            .to(0.1, { scale: 1 })
            .start();
    }

    // ================= SCORE =================

    addScore(amount: number) {
        this.score += amount;
        this.updateUI();

        // 💥 pop анимация
        cc.tween(this.scoreLabel.node)
            .to(0.1, { scale: 1.2 })
            .to(0.1, { scale: 1.0 })
            .start();
    }

    // ================= MOVES =================

    useMove() {
        if (this.isGameOver) return;

        this.moves--;
        this.updateUI();

        // ⚠️ мало ходов → красный
        if (this.moves <= 5) {
            this.movesLabel.node.color = cc.Color.RED;

            cc.tween(this.movesLabel.node)
                .to(0.1, { scale: 1.2 })
                .to(0.1, { scale: 1.0 })
                .start();
        }

        if (this.moves <= 0) {
            this.checkWin();
        }
    }

    // ================= UI =================

    updateUI() {
        if (this.scoreLabel) {
            this.scoreLabel.string = this.score.toString();
        }

        if (this.scoreMaxLabel) {
            this.scoreMaxLabel.string = "/" + this.targetScore;
        }

        if (this.movesLabel) {
            this.movesLabel.string = this.moves.toString();
        }
    }

    // ================= GAME FLOW =================

    onNoMovesAvailable() {
        this.showResult(false);
    }

    checkWin() {
        if (this.score >= this.targetScore) {
            this.showResult(true);
        } else {
            this.showResult(false);
        }
    }

    restart() {
        cc.director.loadScene("Main");
    }

    // ================= RESULT =================

    showResult(isWin: boolean) {
        if (this.isGameOver) return;
        this.isGameOver = true;

        // 🚫 блокируем поле
        this.boardNode.active = false;

        this.resultPopup.active = true;
        this.resultLabel.string = isWin ? "ПОБЕДА" : "ПРОИГРЫШ";

        let panel = this.resultLabel.node.parent;
        let darkBg = this.resultPopup.getChildByName("DarkBg");

        // ===== затемнение =====
        darkBg.opacity = 0;
        cc.tween(darkBg)
            .to(0.25, { opacity: 150 })
            .start();

        // ===== popup анимация =====
        panel.scale = 0.5;
        panel.opacity = 0;

        cc.tween(panel)
            .to(0.25, { scale: 1.1, opacity: 255 }, { easing: 'backOut' })
            .to(0.1, { scale: 1.0 })
            .start();

        // ===== пульсация текста =====
        cc.tween(this.resultLabel.node)
            .repeatForever(
                cc.tween()
                    .to(0.6, { scale: 1.05 })
                    .to(0.6, { scale: 1.0 })
            )
            .start();

        if (isWin) {
            this.playWinEffects();
        } else {
            this.playLoseEffects();
        }
    }

    // ================= WIN FX =================

    playWinEffects() {
        // 🎉 лёгкий “confetti” через scale прыжки
        cc.tween(this.node)
            .repeat(3,
                cc.tween()
                    .to(0.05, { scale: 1.03 })
                    .to(0.05, { scale: 1.0 })
            )
            .start();
    }

    // ================= LOSE FX =================

    playLoseEffects() {
        // 💥 screen shake
        let originalPos = this.node.position.clone();

        cc.tween(this.node)
            .by(0.05, { x: -10 })
            .by(0.05, { x: 20 })
            .by(0.05, { x: -20 })
            .by(0.05, { x: 10 })
            .call(() => {
                this.node.setPosition(originalPos);
            })
            .start();
    }

    test() {
        console.log("click");
    }

    // ================= BOOSTERS =================

    private stopIconPulse() {
        if (this._bombIconPulseTween) {
            this._bombIconPulseTween.stop();
            this._bombIconPulseTween = null;
        }
        if (this._teleportIconPulseTween) {
            this._teleportIconPulseTween.stop();
            this._teleportIconPulseTween = null;
        }

        if (this.boosterBombIcon) this.boosterBombIcon.scale = 1;
        if (this.boosterTeleportIcon) this.boosterTeleportIcon.scale = 1;
    }

    private startIconPulse(icon: cc.Node | null, which: "bomb" | "teleport") {
        if (!icon) return;
        icon.scale = 1;

        const tween = cc.tween(icon)
            .repeatForever(
                cc.tween()
                    .to(0.25, { scale: 1.12 }, { easing: "sineOut" })
                    .to(0.25, { scale: 1.0 }, { easing: "sineIn" })
            )
            .start();

        if (which === "bomb") this._bombIconPulseTween = tween;
        else this._teleportIconPulseTween = tween;
    }

    private syncBoosterIconPulse() {
        this.stopIconPulse();

        if (this.boosterUiMode === "bomb") {
            this.startIconPulse(this.boosterBombIcon, "bomb");
        } else if (this.boosterUiMode === "teleport") {
            this.startIconPulse(this.boosterTeleportIcon, "teleport");
        }
    }

    private updateBoosterLabel(mode: "none" | "bomb" | "teleport") {
        if (!this.boosterModeLabel) return;
        switch (mode) {
            case "bomb":
                this.boosterModeLabel.string = "БУСТЕР: БОМБА";
                break;
            case "teleport":
                this.boosterModeLabel.string = "БУСТЕР: ТЕЛЕПОРТ";
                break;
            case "none":
                this.boosterModeLabel.string = "БУСТЕРЫ";
                break;
            default:
                this.boosterModeLabel.string = "БУСТЕРЫ";
                break;
        }
    }

    activateBoosterBomb() {
        if (!this.board || this.isGameOver) return;
        if (this.boosterBombCount <= 0) return;
        if (this.boosterUiMode === "bomb") {
            this.cancelBooster();
            return;
        }
        const ok = this.board.activateBoosterBomb();
        if (!ok) return;

        this.boosterUiMode = "bomb";
        this.updateBoosterLabel("bomb");
        this.syncBoosterIconPulse();
    }

    activateBoosterTeleport() {
        if (!this.board || this.isGameOver) return;
        if (this.boosterTeleportCount <= 0) return;
        if (this.boosterUiMode === "teleport") {
            this.cancelBooster();
            return;
        }
        const ok = this.board.activateBoosterTeleport();
        if (!ok) return;

        this.boosterUiMode = "teleport";
        this.updateBoosterLabel("teleport");
        this.syncBoosterIconPulse();
    }

    cancelBooster() {
        if (!this.board || this.isGameOver) return;
        this.boosterUiMode = "none";
        this.updateBoosterLabel("none");
        this.syncBoosterIconPulse();
        if (typeof this.board.cancelBoosterMode === "function") {
            this.board.cancelBoosterMode();
        }
    }
}