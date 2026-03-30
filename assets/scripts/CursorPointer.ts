// Learn TypeScript:
//  - https://docs.cocos.com/creator/2.4/manual/en/scripting/typescript.html
// Learn Attribute:
//  - https://docs.cocos.com/creator/2.4/manual/en/scripting/reference/attributes.html
// Learn life-cycle callbacks:
//  - https://docs.cocos.com/creator/2.4/manual/en/scripting/life-cycle-callbacks.html

const {ccclass, property} = cc._decorator;

@ccclass
export default class CursorPointer extends cc.Component {
    onLoad() {
        this.node.on(cc.Node.EventType.MOUSE_ENTER, () => {
            cc.game.canvas.style.cursor = "pointer";
        });

        this.node.on(cc.Node.EventType.MOUSE_LEAVE, () => {
            cc.game.canvas.style.cursor = "default";
        });
    }
}
