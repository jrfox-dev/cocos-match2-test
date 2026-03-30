import { TileType } from "./TileType";

export { TileType } from "./TileType";

const { ccclass, property } = cc._decorator;

@ccclass
export default class Tile extends cc.Component {
    @property
    x: number = 0;

    @property
    y: number = 0;

    @property
    colorId: number = 0;

    @property([cc.SpriteFrame])
    sprites: cc.SpriteFrame[] = [];

    @property(cc.SpriteFrame)
    spriteSuperRow: cc.SpriteFrame = null;

    @property(cc.SpriteFrame)
    spriteSuperColumn: cc.SpriteFrame = null;

    @property(cc.SpriteFrame)
    spriteSuperBomb: cc.SpriteFrame = null;

    @property(cc.SpriteFrame)
    spriteSuperBombLarge: cc.SpriteFrame = null;

    tileType: TileType = TileType.Normal;

    private board: any = null;

    private readonly _baseOpacity: number = 255;
    private readonly _baseScale: number = 1;

    init(board: any, gridX: number, gridY: number, colorId: number, tileType: TileType = TileType.Normal) {
        this.board = board;
        this.tileType = tileType;
        this.setGridPosition(gridX, gridY);
        this.applyVisual(colorId);
    }

    setTileType(type: TileType, colorId: number = this.colorId) {
        this.tileType = type;
        this.applyVisual(colorId);
    }

    /** Только логические координаты сетки (без смены спрайта). */
    setGridPosition(gridX: number, gridY: number) {
        this.x = gridX;
        this.y = gridY;
    }

    private getSuperSpriteFrame(t: TileType): cc.SpriteFrame | null {
        switch (t) {
            case TileType.Row:
                return this.spriteSuperRow;
            case TileType.Column:
                return this.spriteSuperColumn;
            case TileType.Bomb:
                return this.spriteSuperBomb;
            case TileType.SuperBomb:
                return this.spriteSuperBombLarge;
            default:
                return null;
        }
    }

    private applyVisual(colorId: number) {
        this.colorId = colorId;
        const sprite = this.getComponent(cc.Sprite);
        if (!sprite) return;

        if (this.tileType === TileType.Normal) {
            if (this.sprites.length > 0) {
                sprite.spriteFrame = this.sprites[colorId % this.sprites.length];
            }
            this.node.scale = 1;
            this.node.opacity = 255;
            return;
        }

        const sf = this.getSuperSpriteFrame(this.tileType);
        if (sf) {
            sprite.spriteFrame = sf;
        } else if (this.sprites.length > 0) {
            sprite.spriteFrame = this.sprites[0];
        }
        this.node.scale = 1;
        this.node.opacity = 255;
    }

    setColor(id: number) {
        if (this.tileType !== TileType.Normal) return;
        this.colorId = id;
        const sprite = this.getComponent(cc.Sprite);
        if (sprite && this.sprites.length > 0) {
            sprite.spriteFrame = this.sprites[id % this.sprites.length];
        }
    }

    onLoad() {
        this.node.on(cc.Node.EventType.TOUCH_END, this.onClick, this);
    }

    onClick() {
        if (!this.board) return;
        const ret = this.board.onTileClicked(this.x, this.y);
        if (ret != null && typeof (ret as Promise<void>).then === "function") {
            (ret as Promise<void>).catch((e) => cc.error(e));
        }
    }

    /**
     * Визуальное выделение, что сейчас активен бустер.
     * Логика подсветки не меняет `tileType` и спрайты — только opacity/scale.
     */
    setBoosterHighlight(boosterActive: boolean, teleportFirstSelected: boolean) {
        if (!boosterActive) {
            this.node.opacity = this._baseOpacity;
            this.node.scale = this._baseScale;
            return;
        }

        // В режиме телепорта подсвечиваем первую выбранную клетку.
        if (teleportFirstSelected) {
            this.node.opacity = this._baseOpacity;
            this.node.scale = 1.14;
            return;
        }

        // Остальные клетки в режиме бустера чуть приглушаем.
        this.node.opacity = 150;
        this.node.scale = this._baseScale;
    }
}
