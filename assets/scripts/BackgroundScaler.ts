const { ccclass } = cc._decorator;

@ccclass
export default class BackgroundScaler extends cc.Component {

    onLoad() {
        this.updateBackground();
        cc.view.setResizeCallback(() => {
            this.updateBackground();
        });
    }

    updateBackground() {
        let winSize = cc.view.getVisibleSize();

        let sprite = this.node.getComponent(cc.Sprite);
        if (!sprite || !sprite.spriteFrame) return;

        // Background должна масштабироваться/центрироваться вокруг своего центра,
        // независимо от того, где нода стоит в сцене.
        this.node.anchorX = 0.5;
        this.node.anchorY = 0.5;

        let spriteSize = sprite.spriteFrame.getOriginalSize();
        let scaleX = winSize.width / spriteSize.width;
        let scaleY = winSize.height / spriteSize.height;

        // 🔑 COVER (как CSS)
        let scale = Math.max(scaleX, scaleY);

        // Равномерный scale (чтобы не было "полос" от разного scaleX/scaleY)
        this.node.setScale(scale, scale);
    }
}