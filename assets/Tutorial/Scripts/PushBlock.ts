import { _decorator, Component } from 'cc';
const { ccclass, property } = _decorator;

@ccclass('PushBlock')
export class PushBlock extends Component {
    @property({ tooltip: 'Horizontal travel from this endpoint to the opposite endpoint.' })
    travelX = 5.3;

    @property({ min: 0.2, tooltip: 'Seconds for one round trip.' })
    cycleSeconds = 4;

    private origin = 0;
    private time = 0;
    private direction = 1;

    onLoad() {
        this.origin = this.node.worldPosition.x;
    }

    advance(dt: number) {
        this.time += dt;
        const pos = this.node.worldPosition;
        const next = this.origin + this.travelX * (1 - Math.cos(this.time * 2 * Math.PI / Math.max(0.2, this.cycleSeconds))) / 2;
        if (next !== pos.x) this.direction = Math.sign(next - pos.x);
        this.node.setWorldPosition(next, pos.y, pos.z);
    }

    pushX(x: number, z: number, radius: number) {
        const p = this.node.worldPosition;
        const size = this.node.worldScale;
        if (Math.abs(z - p.z) >= size.z / 2 + radius) return x;
        const width = size.x / 2 + radius;
        if (Math.abs(x - p.x) >= width) return x;
        const dx = x - p.x;
        return p.x + (Math.abs(dx) > 0.001 ? Math.sign(dx) : this.direction) * width;
    }
}
