import { _decorator, Component, Vec3 } from 'cc';
const { ccclass, property } = _decorator;

@ccclass('PushBlock')
export class PushBlock extends Component {
    @property({ tooltip: 'Horizontal travel from this endpoint to the opposite endpoint.' })
    travelX = 5.3;

    @property({ min: 0.2, tooltip: 'Seconds for one round trip.' })
    cycleSeconds = 4;

    @property({ tooltip: 'For a hinged arm, signed distance along X from its pivot to its center when closed.' })
    hingeRadius = 0;
    @property({ tooltip: 'Angle from closed to open in degrees.' })
    openAngle = 90;

    private origin = 0;
    private originZ = 0;
    private cosine = 1;
    private sine = 0;
    private time = 0;
    private direction = 1;
    private clockDirection = 1;

    onLoad() {
        this.origin = this.node.worldPosition.x;
        this.originZ = this.node.worldPosition.z;
        this.advance(0);
    }

    advance(dt: number) {
        this.time += dt * this.clockDirection;
        const pos = this.node.worldPosition;
        const cycle = (1 - Math.cos(this.time * 2 * Math.PI / Math.max(0.2, this.cycleSeconds))) / 2;
        if (this.hingeRadius) {
            const degrees = this.openAngle * (1 - cycle);
            this.cosine = Math.cos(degrees * Math.PI / 180);
            this.sine = Math.sin(degrees * Math.PI / 180);
            this.node.setRotationFromEuler(0, degrees, 0);
            this.node.setWorldPosition(this.origin + this.hingeRadius * (this.cosine - 1), pos.y,
                this.originZ - this.hingeRadius * this.sine);
            return;
        }
        const next = this.origin + this.travelX * cycle;
        if (next !== pos.x) this.direction = Math.sign(next - pos.x);
        this.node.setWorldPosition(next, pos.y, pos.z);
    }

    rebound(dt: number) {
        this.clockDirection *= -1;
        this.advance(dt);
    }

    deflect(next: Vec3, radius: number) {
        if (this.hingeRadius) this.deflectAtHinge(next, radius);
        else next.x = this.pushX(next.x, next.z, radius);
    }

    deflectAtHinge(next: Vec3, radius: number) {
        const center = this.node.worldPosition;
        const dx = next.x - center.x, dz = next.z - center.z;
        // Closest point along the rotating arm, with rounded end caps.
        const halfWidth = this.node.worldScale.x * 0.5;
        const along = Math.max(-halfWidth, Math.min(halfWidth, dx * this.cosine - dz * this.sine));
        let nx = dx - along * this.cosine, nz = dz + along * this.sine;
        const distance = Math.hypot(nx, nz);
        const clearance = radius + this.node.worldScale.z * 0.5;
        if (distance >= clearance) return;
        if (distance > 0.0001) { nx /= distance; nz /= distance; }
        else { nx = this.sine; nz = this.cosine; }
        next.x += nx * (clearance - distance);
        next.z += nz * (clearance - distance);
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
