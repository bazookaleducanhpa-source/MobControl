import { _decorator, AnimationClip, Color, Component, Material, MeshRenderer, Node, SkeletalAnimation } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('MobStride')
export class MobStride extends Component {
    @property(Node)
    visual: Node | null = null;

    private renderer: MeshRenderer | null = null;
    private originalMaterials: (Material | null)[] = [];
    private effectMaterial: Material | null = null;
    private effect: 'flash' | 'impact' | null = null;
    private elapsed = 0;
    private defender = false;
    private readonly tint = new Color();

    onLoad() {
        this.renderer = this.visual?.getComponentInChildren(MeshRenderer) ?? null;
        this.originalMaterials = this.renderer?.sharedMaterials.slice() ?? [];
    }

    start() {
        if (this.defender) return;
        const animation = this.visual?.getComponent(SkeletalAnimation);
        const state = animation?.getState('NormieRun');
        if (state) {
            state.wrapMode = AnimationClip.WrapMode.Loop;
            animation!.play('NormieRun');
        }
    }

    markDefender() {
        this.defender = true;
        const body = this.originalMaterials.findIndex(m => m?.name.includes('NormieBlue'));
        if (body >= 0 && this.renderer) {
            const material = this.getEffectMaterial();
            material.setProperty('mainColor', new Color(212, 3, 34, 255));
            this.renderer.setSharedMaterial(material, body);
        }
    }

    flash() {
        if (this.effect !== 'impact') this.beginEffect('flash');
    }

    burst() {
        if (this.effect === 'impact') return;
        this.beginEffect('impact');
    }

    private beginEffect(effect: 'flash' | 'impact') {
        this.effect = effect;
        this.elapsed = 0;
        if (this.renderer) {
            const material = this.getEffectMaterial();
            this.originalMaterials.forEach((_, i) => this.renderer!.setSharedMaterial(material, i));
        }
        this.update(0);
    }

    private getEffectMaterial() {
        if (!this.effectMaterial) {
            this.effectMaterial = new Material();
            this.effectMaterial.initialize({ effectName: 'builtin-unlit', technique: 1 });
        }
        return this.effectMaterial;
    }

    update(dt: number) {
        if (!this.effect) return;
        this.elapsed += dt;
        const flash = this.effect === 'flash';
        const t = Math.min(1, this.elapsed / (flash ? 0.2 : 0.32));
        const pulse = Math.sin(Math.PI * t);
        const scale = flash ? 1 + 0.17 * pulse : 1 + 0.75 * (1 - (1 - t) ** 2);
        this.visual?.setScale(scale, scale, scale);
        if (flash) {
            this.tint.set(35 + 220 * pulse, 140 + 115 * pulse, 255, 255);
        } else {
            const red = Math.min(1, t * 2);
            this.tint.set(255, 210 * (1 - red) + 25 * red, 170 * (1 - red) + 32 * red,
                255 * Math.min(1, (1 - t) / 0.55));
        }
        this.effectMaterial?.setProperty('mainColor', this.tint);
        if (t < 1) return;
        this.effect = null;
        if (flash) {
            if (this.renderer) this.renderer.sharedMaterials = this.originalMaterials;
        } else {
            this.node.destroy();
        }
    }

    onDestroy() {
        this.effectMaterial?.destroy();
    }
}
