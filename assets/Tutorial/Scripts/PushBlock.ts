import { _decorator, Component, Material, MeshRenderer, Vec4 } from 'cc';
const { ccclass } = _decorator;

@ccclass('PushBlock')
export class PushBlock extends Component {
    private count = 0;

    private readonly targetCount = 12;
    private counterMaterial: Material | null = null;
    private readonly uvTransform = new Vec4(1, 1, 0, 0);

    onLoad() {
        this.counterMaterial = this.getComponent(MeshRenderer)?.getMaterialInstance(0) ?? null;
    }

    receiveMob() {
        if (this.count >= this.targetCount) return false;
        this.count++;
        // Each hit advances one column in the counter atlas.
        this.uvTransform.z = this.count / 16;
        this.counterMaterial?.setProperty('tilingOffset', this.uvTransform);
        if (this.count === this.targetCount) {
            this.scheduleOnce(() => { this.node.active = false; }, 0.16);
        }
        return true;
    }
}


