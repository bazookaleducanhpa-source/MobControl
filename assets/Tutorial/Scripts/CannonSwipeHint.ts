import { Camera, Canvas, Color, Graphics, Label, Node, Vec3, view } from 'cc';

// Keep the spotlight out of the separate result canvas camera.
const swipeHintLayer = 1 << 22;

export class CannonSwipeHint {
    private readonly root = new Node('Cannon Swipe Hint');
    private readonly graphics: Graphics;
    private readonly caption: Node;
    private readonly point = new Vec3();
    private elapsed = 0;

    constructor(scene: Node, private readonly worldCamera: Camera) {
        this.root.layer = swipeHintLayer;
        this.root.setParent(scene);
        const cameraNode = new Node('Hint Camera');
        cameraNode.setParent(this.root);
        cameraNode.setPosition(0, 0, 1000);
        const camera = cameraNode.addComponent(Camera);
        camera.projection = Camera.ProjectionType.ORTHO;
        camera.visibility = swipeHintLayer;
        camera.clearFlags = Camera.ClearFlag.DEPTH_ONLY;
        camera.far = 2000;
        camera.priority = 100;
        const canvas = this.root.addComponent(Canvas);
        canvas.cameraComponent = camera;
        this.graphics = this.root.addComponent(Graphics);
        this.caption = new Node('Swipe to aim');
        this.caption.layer = this.root.layer;
        this.caption.setParent(this.root);
        const label = this.caption.addComponent(Label);
        label.string = 'Swipe to aim and launch mobs';
        label.isBold = true;
        label.color = Color.WHITE;
        label.enableOutline = true;
        label.outlineColor = new Color(21, 24, 49);
        label.outlineWidth = 2;
    }

    update(dt: number, mount: Readonly<Vec3>, center: Readonly<Vec3>, half: Readonly<Vec3>) {
        const { width, height } = view.getVisibleSize();
        const camera = this.worldCamera.camera;
        if (!camera.width || !camera.height) return;
        const unit = Math.min(width, height) / 420;
        const leftEdge = -width / 2, bottom = -height / 2;
        let left = Infinity, right = -Infinity, low = Infinity, high = -Infinity;
        for (const x of [-half.x, half.x]) for (const y of [-half.y, half.y]) for (const z of [-half.z, half.z]) {
            this.point.set(mount.x + center.x + x, mount.y + center.y + y, mount.z + center.z + z);
            this.worldCamera.worldToScreen(this.point, this.point);
            const sx = leftEdge + width * this.point.x / camera.width;
            const sy = bottom + height * this.point.y / camera.height;
            left = Math.min(left, sx); right = Math.max(right, sx);
            low = Math.min(low, sy); high = Math.max(high, sy);
        }
        left = Math.max(leftEdge, left - 12 * unit);
        right = Math.min(-leftEdge, right + 12 * unit);
        low = Math.max(bottom, low - 12 * unit);
        high = Math.min(-bottom, high + 12 * unit);
        const g = this.graphics;
        g.clear();
        g.fillColor = new Color(14, 16, 36, 178);
        g.rect(leftEdge, bottom, width, low - bottom);
        g.rect(leftEdge, high, width, -bottom - high);
        g.rect(leftEdge, low, left - leftEdge, high - low);
        g.rect(right, low, -leftEdge - right, high - low);
        g.fill();
        g.strokeColor = new Color(255, 213, 117);
        g.lineWidth = 2.5 * unit;
        g.roundRect(left, low, right - left, high - low, 5 * unit);
        g.stroke();

        const middle = (left + right) / 2;
        const y = high + 33 * unit;
        this.elapsed += dt;
        const handX = middle + Math.sin(this.elapsed * 3.4) * 43 * unit;
        g.strokeColor = Color.WHITE;
        g.lineWidth = 3 * unit;
        for (const side of [-1, 1]) {
            const tip = middle + side * 79 * unit;
            g.moveTo(tip - side * 21 * unit, y);
            g.lineTo(tip, y);
            g.moveTo(tip - side * 9 * unit, y + 8 * unit);
            g.lineTo(tip, y);
            g.lineTo(tip - side * 9 * unit, y - 8 * unit);
        }
        g.stroke();
        g.fillColor = Color.WHITE;
        g.strokeColor = new Color(33, 36, 65);
        g.lineWidth = 1.8 * unit;
        g.moveTo(handX - 4 * unit, y - 12 * unit);
        g.lineTo(handX - 4 * unit, y + 12 * unit);
        g.quadraticCurveTo(handX, y + 20 * unit, handX + 4 * unit, y + 12 * unit);
        g.lineTo(handX + 4 * unit, y);
        g.quadraticCurveTo(handX + 25 * unit, y + 2 * unit, handX + 16 * unit, y - 20 * unit);
        g.lineTo(handX + 13 * unit, y - 25 * unit);
        g.lineTo(handX - 1 * unit, y - 25 * unit);
        g.lineTo(handX - 13 * unit, y - 10 * unit);
        g.quadraticCurveTo(handX - 12 * unit, y - 3 * unit, handX - 4 * unit, y - 12 * unit);
        g.close();
        g.fill();
        g.stroke();
        this.caption.setPosition(middle, y + 33 * unit);
        const label = this.caption.getComponent(Label)!;
        label.fontSize = Math.round(21 * unit);
        label.lineHeight = Math.round(25 * unit);
    }

    destroy() {
        this.root.destroy();
    }
}
