/**
 * Утилиты анимации тайлов (Cocos Creator 2.4.x, только cc.tween).
 */

const DEFAULT_DESTROY_DURATION = 0.2;
const FALL_EASING = "quadIn";
const FALL_MIN_SEC = 0.1;
const FALL_MAX_SEC = 0.3;
const SEC_PER_CELL = 0.05;

export interface AnimateMoveOptions {
    /** Если задано — используется вместо авто-расчёта по расстоянию */
    duration?: number;
    easing?: string;
    /** Размер клетки (пикс.) для расчёта длительности падения */
    cellSize?: number;
}

/**
 * Останавливает все tween на ноде перед новой анимацией (избегает наложения).
 */
export function stopTileTweens(node: cc.Node): void {
    cc.Tween.stopAllByTarget(node);
}

/**
 * Уничтожение: scale 1→0 и opacity→0, ~0.2 c.
 * После resolve нода ещё жива — вызывающий код должен destroy() или пул.
 */
export function animateDestroy(tile: cc.Node, duration: number = DEFAULT_DESTROY_DURATION): Promise<void> {
    stopTileTweens(tile);
    return new Promise<void>((resolve) => {
        cc.tween(tile)
            .to(duration, { scale: 0, opacity: 0 })
            .call(() => resolve())
            .start();
    });
}

const PULSE_PEAK = 0.09;

/**
 * Лёгкое «надувание» перед исчезновением: scale 1 → 1.2 → 0, opacity → 0.
 */
export function animateDestroyWithPulse(tile: cc.Node, totalDuration: number = 0.28): Promise<void> {
    stopTileTweens(tile);
    const rest = Math.max(0.08, totalDuration - PULSE_PEAK);
    return new Promise<void>((resolve) => {
        cc.tween(tile)
            .to(PULSE_PEAK, { scale: 1.2 })
            .to(rest, { scale: 0, opacity: 0 }, { easing: "quadIn" })
            .call(() => resolve())
            .start();
    });
}

/**
 * Уничтожение с задержкой старта (волна от центра взрыва).
 * После delay запускается обычное исчезновение или с пульсом.
 */
export function animateDestroyWithDelay(
    tile: cc.Node,
    delaySec: number,
    usePulse: boolean = false
): Promise<void> {
    stopTileTweens(tile);
    return new Promise<void>((resolve) => {
        cc.tween(tile)
            .delay(Math.max(0, delaySec))
            .call(() => {
                const p = usePulse ? animateDestroyWithPulse(tile) : animateDestroy(tile);
                p.then(() => resolve());
            })
            .start();
    });
}

/**
 * Длительность падения по числу пройденных клеток (рядов/колонок).
 */
export function fallDurationForCells(cells: number): number {
    const c = Math.max(0, cells);
    const raw = c * SEC_PER_CELL;
    return Math.min(FALL_MAX_SEC, Math.max(FALL_MIN_SEC, raw));
}

/**
 * Длительность по модулю разницы координат Y в пикселях (для косых случаев).
 */
export function fallDurationForPixelDistance(pixelDist: number, cellSize: number): number {
    if (cellSize <= 0) return FALL_MIN_SEC;
    const cells = Math.ceil(Math.abs(pixelDist) / cellSize);
    return fallDurationForCells(cells);
}

/**
 * Падение с задержкой старта (для поочерёдного «наполнения» по змейке).
 */
export function animateMoveWithDelay(
    tile: cc.Node,
    targetPos: cc.Vec3,
    delaySec: number,
    options?: AnimateMoveOptions
): Promise<void> {
    stopTileTweens(tile);
    const easing = (options && options.easing) || FALL_EASING;
    let duration: number;
    if (options && options.duration != null) {
        duration = options.duration;
    } else {
        const dy = Math.abs(tile.y - targetPos.y);
        const dx = Math.abs(tile.x - targetPos.x);
        const dist = Math.sqrt(dx * dx + dy * dy);
        const cellSize = (options && options.cellSize && options.cellSize > 0) ? options.cellSize : 100;
        duration = fallDurationForPixelDistance(dist, cellSize);
    }

    return new Promise<void>((resolve) => {
        cc.tween(tile)
            .delay(Math.max(0, delaySec))
            .to(duration, { x: targetPos.x, y: targetPos.y }, { easing })
            .call(() => resolve())
            .start();
    });
}

/**
 * Перемещение ноды в целевую позицию (обычно падение).
 */
export function animateMove(tile: cc.Node, targetPos: cc.Vec3, options?: AnimateMoveOptions): Promise<void> {
    stopTileTweens(tile);
    const easing = (options && options.easing) || FALL_EASING;
    let duration: number;
    if (options && options.duration != null) {
        duration = options.duration;
    } else {
        const dy = Math.abs(tile.y - targetPos.y);
        const dx = Math.abs(tile.x - targetPos.x);
        const dist = Math.sqrt(dx * dx + dy * dy);
        const cellSize = (options && options.cellSize && options.cellSize > 0) ? options.cellSize : 100;
        duration = fallDurationForPixelDistance(dist, cellSize);
    }

    return new Promise<void>((resolve) => {
        cc.tween(tile)
            .to(duration, { x: targetPos.x, y: targetPos.y }, { easing })
            .call(() => resolve())
            .start();
    });
}

/**
 * Ожидание нескольких анимаций параллельно (аналог Promise.all).
 */
export function waitAllAnimations(promises: Promise<void>[]): Promise<void> {
    return Promise.all(promises).then(() => undefined);
}
