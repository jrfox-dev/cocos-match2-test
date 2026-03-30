const { ccclass, property } = cc._decorator;

@ccclass
export default class PulseButton extends cc.Component {

    @property
    minScale: number = 1.0;   // минимальный масштаб пульсации
    @property
    maxScale: number = 1.1;   // максимальный масштаб пульсации
    @property
    pulseDuration: number = 0.5; // время пульсации

    @property
    pressScale: number = 0.9;  // масштаб при нажатии

    private pulseTween: cc.Tween = null;

    onLoad() {
        this.startPulse();
    }

    // ===== ПУЛЬСАЦИЯ =====
    startPulse() {
        this.stopPulse();

        this.pulseTween = cc.tween(this.node)
            .repeatForever(
                cc.tween()
                    .to(this.pulseDuration, { scale: this.maxScale }, { easing: "sineOut" })
                    .to(this.pulseDuration, { scale: this.minScale }, { easing: "sineIn" })
            )
            .start();
    }

    stopPulse() {
        if (this.pulseTween) {
            this.pulseTween.stop();
            this.pulseTween = null;
        }
    }

    // ===== НАЖАТИЕ =====
    onClickDown() {

        console.log("down")

        this.stopPulse();

        // плавное вдавливание
        cc.tween(this.node)
            .to(0.1, { scale: this.pressScale }, { easing: "backIn" })
            .start();
    }

    // ===== ОТПУСКАНИЕ =====
    onClickUp() {


         console.log("up")

        cc.tween(this.node)
            .to(0.1, { scale: this.maxScale }, { easing: "backOut" })
            .call(() => this.startPulse())
            .start();
    }
}