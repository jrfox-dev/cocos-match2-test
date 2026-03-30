import Tile from "./Tile";
import { TileType } from "./TileType";
import {
    animateDestroy,
    animateDestroyWithDelay,
    animateDestroyWithPulse,
    animateMove,
    animateMoveWithDelay,
    fallDurationForCells,
    waitAllAnimations,
} from "./TileTweenUtils";

const { ccclass, property } = cc._decorator;

enum BoosterMode {
    None = 0,
    Bomb = 1,
    Teleport = 2,
}

@ccclass
export default class Board extends cc.Component {

    @property(cc.Prefab)
    tilePrefab: cc.Prefab = null;

    @property
    width: number = 8;

    @property
    height: number = 8;

    @property
    tileSizeW: number = 100;

    @property
    tileSizeH: number = 100;

    @property
    colorsCount: number = 5;

    /**
     * Минимум клеток в сожжённой группе, чтобы появился супер (включительно).
     * Раньше использовалось `length > threshold` — при threshold = 9 группа из 9 клеток не давала бонус; теперь явно «не меньше N».
     */
    @property
    minGroupSizeForSuper: number = 5;

    /** Радиус для типа Bomb (Чебышёв: квадрат). */
    @property
    bombRadius: number = 2;

    /** Радиус для бустера “бомба” (Чебышёв: квадрат). */
    @property
    boosterBombRadius: number = 2;

    // NOTE: радиус супер-бомбы не используется: 7+ тайлов → уничтожение всего поля.

    /** Задержка между «кольцами» волны уничтожения от супер-тайла (сек на 1 шаг Chebyshev). */
    @property
    powerWaveStagger: number = 0.038;

    @property
    snakeFillStagger: number = 0.022;

    @property
    snakeFillSpawnAboveTop: number = 3;

    tiles: (Tile | null)[][] = [];

    game: any = null;

    private _busy = false;

    private boosterMode: BoosterMode = BoosterMode.None;
    private teleportFirst: { x: number; y: number } | null = null;
    private readonly maxRegenerateAttempts: number = 25;

    async init(game: any) {
        this.game = game;
        this._busy = true;
        try {
            await this.drawSnakeFill();
            const hasMoves = await this.ensureMovesAvailable();
            if (!hasMoves) this.game.onNoMovesAvailable();
        } finally {
            this._busy = false;
        }
    }

    // ================= BOOSTERS =================

    activateBoosterBomb(): boolean {
        if (this._busy) return;
        if (this.boosterMode === BoosterMode.Bomb) return;
        this.boosterMode = BoosterMode.Bomb;
        this.teleportFirst = null;
        this.updateBoosterHighlight();
        return true;
    }

    activateBoosterTeleport(): boolean {
        if (this._busy) return;
        if (this.boosterMode === BoosterMode.Teleport) return;
        this.boosterMode = BoosterMode.Teleport;
        this.teleportFirst = null;
        this.updateBoosterHighlight();
        return true;
    }

    cancelBoosterMode() {
        this.boosterMode = BoosterMode.None;
        this.teleportFirst = null;
        this.updateBoosterHighlight();
    }

    private updateBoosterHighlight() {
        if (!this.tiles || this.tiles.length === 0) return;
        const boosterActive = this.boosterMode !== BoosterMode.None;
        const first = this.teleportFirst;

        for (let row = 0; row < this.height; row++) {
            for (let col = 0; col < this.width; col++) {
                const t = this.tiles[row][col];
                if (!t) continue;
                const teleportFirstSelected =
                    boosterActive &&
                    this.boosterMode === BoosterMode.Teleport &&
                    first != null &&
                    first.x === col &&
                    first.y === row;
                t.setBoosterHighlight(boosterActive, teleportFirstSelected);
            }
        }
    }

    logicalToWorld(col: number, row: number): cc.Vec3 {
        return cc.v3(col * this.tileSizeW, -row * this.tileSizeH, 0);
    }

    private spawnStartYForRow(row: number, stackIndexInColumn: number): number {
        const targetY = -row * this.tileSizeH;
        const extraRows = this.height - row + 2 + stackIndexInColumn;
        return targetY + extraRows * this.tileSizeH;
    }

    private buildSnakeCellOrder(): { col: number; row: number }[] {
        const order: { col: number; row: number }[] = [];
        for (let fromBottom = 0; fromBottom < this.height; fromBottom++) {
            const row = this.height - 1 - fromBottom;
            const leftToRight = (fromBottom % 2) === 0;
            if (leftToRight) {
                for (let col = 0; col < this.width; col++) {
                    order.push({ col, row });
                }
            } else {
                for (let col = this.width - 1; col >= 0; col--) {
                    order.push({ col, row });
                }
            }
        }
        return order;
    }

    private introSpawnFromTop(col: number): cc.Vec3 {
        const topY = this.tileSizeH * (1 + this.snakeFillSpawnAboveTop);
        return cc.v3(col * this.tileSizeW, topY, 0);
    }

    private async drawSnakeFill(): Promise<void> {
        this.node.removeAllChildren();
        this.tiles = [];
        for (let y = 0; y < this.height; y++) {
            this.tiles[y] = [];
            for (let x = 0; x < this.width; x++) {
                this.tiles[y][x] = null;
            }
        }

        const order = this.buildSnakeCellOrder();
        const moves: Promise<void>[] = [];

        for (let i = 0; i < order.length; i++) {
            const { col, row } = order[i];
            const colorId = Math.floor(Math.random() * this.colorsCount);
            const start = this.introSpawnFromTop(col);
            const target = this.logicalToWorld(col, row);
            const tile = this.createTileNode(col, row, colorId, start, TileType.Normal);
            this.tiles[row][col] = tile;

            const cells = Math.ceil((start.y - target.y) / this.tileSizeH);
            const duration = fallDurationForCells(Math.max(1, cells));
            const delay = i * this.snakeFillStagger;

            moves.push(
                animateMoveWithDelay(tile.node, target, delay, {
                    duration,
                    easing: "quadIn",
                    cellSize: this.tileSizeH,
                })
            );
        }

        await waitAllAnimations(moves);
    }

    /**
     * Гарантирует, что на поле есть хотя бы один доступный ход.
     * Если ходов нет — полностью перегенерирует поле.
     */
    private async ensureMovesAvailable(): Promise<boolean> {
        let attempts = 0;
        while (!this.hasMoves() && attempts < this.maxRegenerateAttempts) {
            attempts++;
            await this.drawSnakeFill();
        }
        return this.hasMoves();
    }

    private createTileNode(
        col: number,
        row: number,
        colorId: number,
        worldPos?: cc.Vec3,
        tileType: TileType = TileType.Normal
    ): Tile {
        const tileNode = cc.instantiate(this.tilePrefab);
        tileNode.parent = this.node;
        const pos = worldPos != null ? worldPos : this.logicalToWorld(col, row);
        tileNode.setPosition(pos);
        tileNode.zIndex = -row;
        const tile = tileNode.getComponent(Tile);
        tile.init(this, col, row, colorId, tileType);
        return tile;
    }

    /**
     * Тип супер-тайла по числу снятых клеток и форме группы:
     * ≥7 — SuperBomb, 6 — Bomb, иначе (5+ при пороге) — Row или Column по ориентации;
     * при равенстве ширины/высоты bbox — случайно Row или Column.
     */
    private computeSuperTypeForGroup(group: { x: number; y: number }[]): TileType {
        const n = group.length;
        if (n >= 7) return TileType.SuperBomb;
        if (n === 6) return TileType.Bomb;
        return this.rowOrColumnFromGroupOrientation(group);
    }

    /**
     * Одна строка → Row, один столбец → Column; иначе сравнение span по col/row;
     * при равенстве — случайно.
     */
    private rowOrColumnFromGroupOrientation(group: { x: number; y: number }[]): TileType {
        const n = group.length;
        if (n === 0) return TileType.Row;

        let minR = Infinity;
        let maxR = -Infinity;
        let minC = Infinity;
        let maxC = -Infinity;
        for (let i = 0; i < n; i++) {
            const p = group[i];
            minR = Math.min(minR, p.y);
            maxR = Math.max(maxR, p.y);
            minC = Math.min(minC, p.x);
            maxC = Math.max(maxC, p.x);
        }
        const rowSpan = maxR - minR + 1;
        const colSpan = maxC - minC + 1;

        if (rowSpan === 1) return TileType.Row;
        if (colSpan === 1) return TileType.Column;
        if (colSpan > rowSpan) return TileType.Row;
        if (rowSpan > colSpan) return TileType.Column;
        return Math.random() < 0.5 ? TileType.Row : TileType.Column;
    }

    private spawnSuperTileAt(col: number, row: number, ttype: TileType): void {
        const tile = this.createTileNode(col, row, 0, undefined, ttype);
        this.tiles[row][col] = tile;
    }

    async onTileClicked(x: number, y: number): Promise<void> {
        if (this._busy) return;

        const clicked = this.tiles[y] && this.tiles[y][x];
        if (!clicked) return;

        // ===== BOOSTER MODE: обрабатываем до матч-логики =====
        if (this.boosterMode !== BoosterMode.None) {
            // Бустер “бомба”: один клик по клетке -> уничтожение в радиусе.
            if (this.boosterMode === BoosterMode.Bomb) {
                this._busy = true;
                try {
                    const col = x;
                    const row = y;
                    await this.activateBoosterBombAt(col, row);
                } finally {
                    this._busy = false;
                }
                return;
            }

            // Бустер “телепорт”: 1-й клик - выбор, 2-й - обмен.
            if (this.boosterMode === BoosterMode.Teleport) {
                // Первый клик: запоминаем клетку и обновляем подсветку.
                if (this.teleportFirst == null) {
                    this.teleportFirst = { x, y };
                    this.updateBoosterHighlight();
                    return;
                }

                // Второй клик: меняем местами.
                const first = this.teleportFirst;
                const second = { x, y };
                this.teleportFirst = null;

                this._busy = true;
                try {
                    await this.performTeleportSwapAndResolve(first, second);
                } finally {
                    this._busy = false;
                }
                return;
            }
        }

        if (clicked.tileType !== TileType.Normal) {
            this._busy = true;
            try {
                await this.activatePower(clicked);
            } finally {
                this._busy = false;
            }
            return;
        }

        const group = this.getGroup(x, y);
        if (group.length < 2) return;

        this._busy = true;
        try {
            await this.removeMatches(group, { x, y });
            await this.collapseColumns();
            await this.spawnNewTiles();

            this.game.addScore(group.length * 10);
            this.game.useMove();

            if (!this.hasMoves()) {
                const hasMoves = await this.ensureMovesAvailable();
                if (!hasMoves) this.game.onNoMovesAvailable();
            }
        } finally {
            this._busy = false;
        }
    }

    private async activateBoosterBombAt(col: number, row: number): Promise<void> {
        // Списываем бустер в момент использования (клик по тайлу в режиме “бомба”).
        if (typeof this.game.consumeBooster === "function") {
            const ok = this.game.consumeBooster("bomb");
            if (!ok) {
                if (typeof this.game.cancelBooster === "function") this.game.cancelBooster();
                return;
            }
        }

        const targets = this.clearRadius(row, col, this.boosterBombRadius);
        if (targets.length === 0) {
            if (typeof this.game.cancelBooster === "function") this.game.cancelBooster();
            return;
        }

        await this.removeTilesWithAnimation(targets, true, { col, row });
        await this.collapseColumns();
        await this.spawnNewTiles();

        // После применения бустера выключаем режим.
        if (typeof this.game.cancelBooster === "function") this.game.cancelBooster();

        this.game.addScore(targets.length * 10);
        this.game.useMove();

        if (!this.hasMoves()) {
            const hasMoves = await this.ensureMovesAvailable();
            if (!hasMoves) this.game.onNoMovesAvailable();
        }
    }

    private async performTeleportSwapAndResolve(
        first: { x: number; y: number },
        second: { x: number; y: number }
    ): Promise<void> {
        // Списываем бустер в момент использования (2-й клик в режиме “телепорт”).
        if (typeof this.game.consumeBooster === "function") {
            const ok = this.game.consumeBooster("teleport");
            if (!ok) {
                if (typeof this.game.cancelBooster === "function") this.game.cancelBooster();
                return;
            }
        }

        // 1) анимируем обмен + сразу обновляем логическую сетку
        await this.swapTilesWithAnimation(first, second);

        // 2) ищем совпадения в точках обмена
        const groupA = this.getGroup(first.x, first.y);
        const groupB = this.getGroup(second.x, second.y);

        const coordsToRemove = new Set<string>();
        const groupAKeys = new Set<string>();
        const groupBKeys = new Set<string>();
        if (groupA.length >= 2) {
            for (const p of groupA) {
                const k = `${p.x}_${p.y}`;
                coordsToRemove.add(k);
                groupAKeys.add(k);
            }
        }
        if (groupB.length >= 2) {
            for (const p of groupB) {
                const k = `${p.x}_${p.y}`;
                coordsToRemove.add(k);
                groupBKeys.add(k);
            }
        }

        // 3) если совпадений нет — просто списываем ход и выходим
        if (coordsToRemove.size < 2) {
            if (typeof this.game.cancelBooster === "function") this.game.cancelBooster();
            this.game.useMove();
            if (!this.hasMoves()) {
                const hasMoves = await this.ensureMovesAvailable();
                if (!hasMoves) this.game.onNoMovesAvailable();
            }
            return;
        }

        const secondKey = `${second.x}_${second.y}`;
        const groupAContainsSecond = groupA.some((p) => `${p.x}_${p.y}` === secondKey);
        const groupBContainsSecond = groupB.some((p) => `${p.x}_${p.y}` === secondKey);

        // 4) удаляем совпадения.
        // Важно: если groupA и groupB — один и тот же связный компонент, нельзя вызывать removeMatches два раза:
        // первая операция может превратить “кликнутую” клетку в super-тайл и оставить её живой, а вторая — уничтожить.
        const groupsAreIdentical =
            groupAKeys.size > 0 &&
            groupAKeys.size === groupBKeys.size &&
            Array.from(groupAKeys).every((k) => groupBKeys.has(k));

        if (groupsAreIdentical) {
            await this.removeMatches(groupA, { x: second.x, y: second.y });
        } else {
            // Разные группы: удаляем обе, но super-тип создаём только по второй кликнутой клетке.
            if (groupA.length >= 2) {
                await this.removeMatches(groupA, groupAContainsSecond ? { x: second.x, y: second.y } : undefined);
            }
            if (groupB.length >= 2) {
                await this.removeMatches(groupB, groupBContainsSecond ? { x: second.x, y: second.y } : undefined);
            }
        }

        await this.collapseColumns();
        await this.spawnNewTiles();

        // После применения бустера выключаем режим.
        if (typeof this.game.cancelBooster === "function") this.game.cancelBooster();

        this.game.addScore(coordsToRemove.size * 10);
        this.game.useMove();

        if (!this.hasMoves()) {
            const hasMoves = await this.ensureMovesAvailable();
            if (!hasMoves) this.game.onNoMovesAvailable();
        }
    }

    private async swapTilesWithAnimation(
        a: { x: number; y: number },
        b: { x: number; y: number }
    ): Promise<void> {
        const tileA = this.tiles[a.y][a.x];
        const tileB = this.tiles[b.y][b.x];
        if (!tileA || !tileB) return;
        if (a.x === b.x && a.y === b.y) return;

        // Обновляем ссылки в матрице и координаты тайлов до поиска групп.
        this.tiles[a.y][a.x] = tileB;
        this.tiles[b.y][b.x] = tileA;

        tileA.setGridPosition(b.x, b.y);
        tileA.node.zIndex = -b.y;
        tileB.setGridPosition(a.x, a.y);
        tileB.node.zIndex = -a.y;

        const targetA = this.logicalToWorld(a.x, a.y);
        const targetB = this.logicalToWorld(b.x, b.y);

        const cells = Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
        const duration = fallDurationForCells(Math.max(1, cells));

        await waitAllAnimations([
            animateMove(tileA.node, targetB, { duration, easing: "quadIn", cellSize: this.tileSizeH }),
            animateMove(tileB.node, targetA, { duration, easing: "quadIn", cellSize: this.tileSizeH }),
        ]);
    }

    /**
     * Все тайлы, которые снимает один супер-тайл (без цепи).
     */
    private collectTilesForSuper(tile: Tile): Tile[] {
        const row = tile.y;
        const col = tile.x;
        switch (tile.tileType) {
            case TileType.Row:
                return this.clearRow(row);
            case TileType.Column:
                return this.clearColumn(col);
            case TileType.Bomb:
                return this.clearRadius(row, col, this.bombRadius);
            case TileType.SuperBomb:
                return this.clearBoard();
            default:
                return [];
        }
    }

    /**
     * Цепная реакция: взрыв задевает другие суперы — они тоже срабатывают (BFS по суперам).
     */
    private resolveChainDestruction(startTile: Tile): Tile[] {
        const expanded = new Set<Tile>();
        const all = new Set<Tile>();
        const queue: Tile[] = [startTile];

        while (queue.length > 0) {
            const s = queue.shift();
            if (!s || expanded.has(s)) continue;
            expanded.add(s);

            const batch = this.collectTilesForSuper(s);
            for (let i = 0; i < batch.length; i++) {
                const t = batch[i];
                if (!t) continue;
                all.add(t);
                if (t.tileType !== TileType.Normal && !expanded.has(t)) {
                    queue.push(t);
                }
            }
        }
        return this.uniqueTiles(Array.from(all));
    }

    /**
     * Активация супер-тайла: не матч-3, а эффект по типу + цепь.
     */
    async activatePower(tile: Tile): Promise<void> {
        const col = tile.x;
        const row = tile.y;

        if (tile.tileType === TileType.Normal) return;

        const targets = this.resolveChainDestruction(tile);
        if (targets.length === 0) return;

        await this.removeTilesWithAnimation(targets, true, { col, row });
        await this.collapseColumns();
        await this.spawnNewTiles();

        this.game.addScore(targets.length * 10);
        this.game.useMove();

        if (!this.hasMoves()) {
            const hasMoves = await this.ensureMovesAvailable();
            if (!hasMoves) this.game.onNoMovesAvailable();
        }
    }

    /** Все тайлы в строке (для эффекта «строка»). */
    clearRow(row: number): Tile[] {
        const res: Tile[] = [];
        if (row < 0 || row >= this.height) return res;
        for (let col = 0; col < this.width; col++) {
            const t = this.tiles[row][col];
            if (t) res.push(t);
        }
        return res;
    }

    /** Все тайлы в столбце. */
    clearColumn(col: number): Tile[] {
        const res: Tile[] = [];
        if (col < 0 || col >= this.width) return res;
        for (let row = 0; row < this.height; row++) {
            const t = this.tiles[row][col];
            if (t) res.push(t);
        }
        return res;
    }

    /**
     * Квадрат Чебышёва: max(|dr|, |dc|) <= radius.
     */
    clearRadius(centerRow: number, centerCol: number, radius: number): Tile[] {
        const res: Tile[] = [];
        const r = Math.max(0, radius);
        for (let row = 0; row < this.height; row++) {
            for (let col = 0; col < this.width; col++) {
                const dr = Math.abs(row - centerRow);
                const dc = Math.abs(col - centerCol);
                if (Math.max(dr, dc) <= r) {
                    const t = this.tiles[row][col];
                    if (t) res.push(t);
                }
            }
        }
        return res;
    }

    clearBoard(): Tile[] {
        const res: Tile[] = [];
        for (let row = 0; row < this.height; row++) {
            for (let col = 0; col < this.width; col++) {
                const t = this.tiles[row][col];
                if (t) res.push(t);
            }
        }
        return res;
    }

    private uniqueTiles(tiles: Tile[]): Tile[] {
        const seen = new Set<Tile>();
        const out: Tile[] = [];
        for (const t of tiles) {
            if (!t || seen.has(t)) continue;
            seen.add(t);
            out.push(t);
        }
        return out;
    }

    /**
     * Расстояние Чебышёва от центра взрыва (для волны: сначала ближайшие клетки).
     */
    private chebyshevFromCenter(col: number, row: number, centerCol: number, centerRow: number): number {
        return Math.max(Math.abs(row - centerRow), Math.abs(col - centerCol));
    }

    /**
     * @param waveFrom — центр супер-тайла: волна уничтожения от ближних к дальним; без неё — все разом.
     */
    private async removeTilesWithAnimation(
        tiles: Tile[],
        usePulse: boolean,
        waveFrom?: { col: number; row: number }
    ): Promise<void> {
        const unique = this.uniqueTiles(tiles);
        for (const t of unique) {
            if (this.tiles[t.y] && this.tiles[t.y][t.x] === t) {
                this.tiles[t.y][t.x] = null;
            }
        }

        let promises: Promise<void>[];
        if (waveFrom) {
            const c0 = waveFrom.col;
            const r0 = waveFrom.row;
            unique.sort((a, b) => {
                const da = this.chebyshevFromCenter(a.x, a.y, c0, r0);
                const db = this.chebyshevFromCenter(b.x, b.y, c0, r0);
                if (da !== db) return da - db;
                if (a.y !== b.y) return a.y - b.y;
                return a.x - b.x;
            });
            promises = unique.map((tile) => {
                const ring = this.chebyshevFromCenter(tile.x, tile.y, c0, r0);
                const delay = ring * this.powerWaveStagger;
                return animateDestroyWithDelay(tile.node, delay, usePulse);
            });
        } else {
            const run = usePulse ? animateDestroyWithPulse : animateDestroy;
            promises = unique.map((tile) => run(tile.node));
        }

        await waitAllAnimations(promises);
        for (const t of unique) {
            t.node.destroy();
        }
    }

    private async removeMatches(
        group: { x: number; y: number }[],
        clickForSuper?: { x: number; y: number }
    ): Promise<void> {
        let clickedTile: Tile | null = null;
        let superType: TileType | null = null;

        if (
            clickForSuper != null &&
            group.length >= this.minGroupSizeForSuper &&
            this.isInside(clickForSuper.x, clickForSuper.y)
        ) {
            const t = this.tiles[clickForSuper.y][clickForSuper.x];
            if (t && t.tileType === TileType.Normal) {
                clickedTile = t;
                superType = this.computeSuperTypeForGroup(group);
            }
        }

        const toDestroy: Tile[] = [];
        for (const p of group) {
            const t = this.tiles[p.y][p.x];
            if (!t) continue;

            if (clickedTile && t === clickedTile && superType != null) {
                // Замена: оставляем ноду на месте клика, меняем тип/спрайт.
                clickedTile.setTileType(superType);
                cc.Tween.stopAllByTarget(clickedTile.node);
                cc.tween(clickedTile.node)
                    .to(0.06, { scale: 1.15 })
                    .to(0.06, { scale: 1.0 })
                    .start();
                continue;
            }

            this.tiles[p.y][p.x] = null;
            toDestroy.push(t);
        }

        await waitAllAnimations(toDestroy.map((t) => animateDestroy(t.node)));
        for (const t of toDestroy) {
            t.node.destroy();
        }
    }

    private snapshotTilePositions(): Map<Tile, { col: number; row: number }> {
        const snap = new Map<Tile, { col: number; row: number }>();
        for (let row = 0; row < this.height; row++) {
            for (let col = 0; col < this.width; col++) {
                const t = this.tiles[row][col];
                if (t) snap.set(t, { col, row });
            }
        }
        return snap;
    }

    private applyGravityLogical(): void {
        for (let x = 0; x < this.width; x++) {
            const column: (Tile | null)[] = [];
            for (let y = 0; y < this.height; y++) {
                if (this.tiles[y][x] !== null) {
                    column.push(this.tiles[y][x]);
                }
            }
            while (column.length < this.height) {
                column.unshift(null);
            }
            for (let y = 0; y < this.height; y++) {
                this.tiles[y][x] = column[y];
            }
        }
    }

    private async collapseColumns(): Promise<void> {
        const before = this.snapshotTilePositions();
        this.applyGravityLogical();

        const moves: Promise<void>[] = [];

        for (let row = 0; row < this.height; row++) {
            for (let col = 0; col < this.width; col++) {
                const tile = this.tiles[row][col];
                if (!tile) continue;

                const prev = before.get(tile);
                if (!prev) continue;

                tile.setGridPosition(col, row);
                tile.node.zIndex = -row;

                if (prev.row === row && prev.col === col) continue;

                const target = this.logicalToWorld(col, row);
                const cells = Math.abs(row - prev.row) + Math.abs(col - prev.col);
                const duration = fallDurationForCells(cells);
                moves.push(
                    animateMove(tile.node, target, {
                        duration,
                        easing: "quadIn",
                        cellSize: this.tileSizeH,
                    })
                );
            }
        }

        await waitAllAnimations(moves);
    }

    private async spawnNewTiles(): Promise<void> {
        const moves: Promise<void>[] = [];

        for (let x = 0; x < this.width; x++) {
            let stackIndex = 0;
            for (let y = 0; y < this.height; y++) {
                if (this.tiles[y][x] !== null) continue;

                const colorId = Math.floor(Math.random() * this.colorsCount);
                const tile = this.createTileNode(x, y, colorId, undefined, TileType.Normal);
                this.tiles[y][x] = tile;

                const target = this.logicalToWorld(x, y);
                const startY = this.spawnStartYForRow(y, stackIndex);
                tile.node.setPosition(target.x, startY);
                tile.node.zIndex = -y;
                stackIndex++;

                const cells = Math.ceil((startY - target.y) / this.tileSizeH);
                const duration = fallDurationForCells(Math.max(1, cells));
                moves.push(
                    animateMove(tile.node, target, {
                        duration,
                        easing: "quadIn",
                        cellSize: this.tileSizeH,
                    })
                );
            }
        }

        await waitAllAnimations(moves);
    }

    getGroup(x: number, y: number): { x: number; y: number }[] {
        const start = this.tiles[y] && this.tiles[y][x];
        if (!start || start.tileType !== TileType.Normal) return [];

        const color = start.colorId;
        const visited: { [key: string]: boolean } = {};
        const result: { x: number; y: number }[] = [];
        const stack = [{ x, y }];

        while (stack.length > 0) {
            const p = stack.pop();
            const key = `${p.x}_${p.y}`;

            if (visited[key]) continue;
            visited[key] = true;

            if (!this.isInside(p.x, p.y)) continue;

            const tile = this.tiles[p.y][p.x];
            if (!tile || tile.tileType !== TileType.Normal || tile.colorId !== color) continue;

            result.push(p);

            stack.push({ x: p.x + 1, y: p.y });
            stack.push({ x: p.x - 1, y: p.y });
            stack.push({ x: p.x, y: p.y + 1 });
            stack.push({ x: p.x, y: p.y - 1 });
        }

        return result;
    }

    hasMoves(): boolean {
        for (let y = 0; y < this.height; y++) {
            for (let x = 0; x < this.width; x++) {
                const t = this.tiles[y][x];
                if (!t || t.tileType !== TileType.Normal) continue;
                const group = this.getGroup(x, y);
                if (group.length >= 2) return true;
            }
        }
        return false;
    }

    isInside(x: number, y: number): boolean {
        return x >= 0 && x < this.width && y >= 0 && y < this.height;
    }
}
