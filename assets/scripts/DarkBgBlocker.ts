const { ccclass, property } = cc._decorator;

@ccclass
export default class DarkBgBlocker extends cc.Component {

    onLoad() {
        this.node.on(cc.Node.EventType.TOUCH_START, this.onTouch, this);
        this.node.on(cc.Node.EventType.TOUCH_MOVE, this.onTouch, this);
        this.node.on(cc.Node.EventType.TOUCH_END, this.onTouch, this);
        this.node.on(cc.Node.EventType.TOUCH_CANCEL, this.onTouch, this);
    }

    onTouch(event: cc.Event.EventTouch) {
        event.stopPropagation(); // не даёт события пройти дальше
    }
}