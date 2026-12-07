import { _decorator, Color, Component, Graphics, Label, Node, Sprite, SpriteFrame, Texture2D, UITransform } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('TechBattleHud')
export class TechBattleHud extends Component {
    @property(Texture2D) powerIcon: Texture2D | null = null;

    private frame: SpriteFrame | null = null;
    private panel: Node;
    private ink: Graphics;
    private height = 0;

    start() {
        this.panel = new Node('Battle overlay');
        this.panel.layer = this.node.layer;
        this.node.addChild(this.panel);
        this.ink = this.panel.addComponent(Graphics);
        this.addText('119', -147, 17);
        this.addText('96', 147, 17);
        if (this.powerIcon) {
            this.frame = new SpriteFrame();
            this.frame.texture = this.powerIcon;
            for (const x of [-180, 119]) {
                const node = this.child('Deck strength');
                const sprite = node.addComponent(Sprite);
                sprite.spriteFrame = this.frame;
                sprite.sizeMode = Sprite.SizeMode.CUSTOM;
                sprite.color = x < 0 ? new Color(94,202,255) : new Color(255,112,151);
                node.getComponent(UITransform)!.setContentSize(17, 22);
                node.setPosition(x, 0);
            }
        }
        this.lateUpdate();
    }

    private child(name: string) {
        const node = new Node(name);
        node.layer = this.node.layer;
        this.panel.addChild(node);
        return node;
    }

    private addText(value: string, x: number, size: number) {
        const node = this.child(value);
        node.setPosition(x, 0);
        const label = node.addComponent(Label);
        label.string = value;
        label.fontSize = size;
        label.lineHeight = size + 2;
        label.isBold = true;
        return label;
    }

    lateUpdate() {
        if (!this.panel) return;
        const canvas = this.node.getComponent(UITransform)!;
        const scale = canvas.width / 420;
        if (scale <= 0) return;
        this.panel.setScale(scale, scale, 1);
        const height = canvas.height / scale;
        if (this.height === height) return;
        this.height = height;
        const top = height * 0.425;
        for (const child of this.panel.children) child.setPosition(child.position.x, top, 0);
        const g = this.ink;
        g.clear();
        g.fillColor = new Color(29,29,48,215);
        for (const x of [-201,100]) { g.roundRect(x,top-15,101,30,14); g.fill(); }

    }

    onDestroy() { this.frame?.destroy(); }
}
