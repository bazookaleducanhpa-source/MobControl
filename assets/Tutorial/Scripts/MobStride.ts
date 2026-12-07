import { _decorator, AnimationClip, AnimationState, Color, Component, Material, MeshRenderer, Node, SkeletalAnimation, Vec4 } from 'cc';

const { ccclass, property } = _decorator;
// Baked skeletons can share a draw call while playing different frames of the run cycle.
const crowdMaterials = new Map<Material, { material: Material; users: number }>();

@ccclass('MobStride')
export class MobStride extends Component {
    @property(Node)
    visual: Node | null = null;

    @property(Material)
    bodyFinish: Material | null = null;

    @property({ tooltip: 'Imported body material to shade with bodyFinish.' })
    bodySlotName = '';
    private gateCoat: Material | null = null;
    private readonly coatResponse = new Vec4(1, 0, 0, 0);
    private gateOffset = 0;

    @property({ min: 0, tooltip: 'Player running speed in world units per second.' })
    runSpeed = 4;

    @property({ min: 0.1, tooltip: 'Playback rate of the running stride at a given travel speed.' })
    runCadence = 1;

    @property({ min: 0, tooltip: 'Enemy running speed in world units per second.' })
    enemyRunSpeed = 2.6;

    @property({ type: Color, tooltip: 'Body color applied to enemy mobs.' })
    enemyColor = new Color(255, 133, 145, 255);

    private runState: AnimationState | null = null;
    private fighting = false;
    private defender = false;
    private heading = 0;
    private phase = Math.random() * Math.PI * 2;
    private strideRate = 1;
    private groundHeight = 0;
    private renderer: MeshRenderer | null = null;
    private originalMaterials: (Material | null)[] = [];
    private readonly sources: Material[] = [];
    private enemyBody: Material | null = null;
    private effectMaterial: Material | null = null;
    private effect: 'flash' | 'impact' | null = null;
    private elapsed = 0;
    @property({ min: 0, tooltip: 'Seconds to hold the mob at the point of impact.' })
    impactHold = 0.12;

    @property({ min: 0.05, tooltip: 'Seconds for the explosion to expand and fade.' })
    burstDuration = 0.24;
    private readonly tint = new Color();

    onLoad() {
        this.groundHeight = this.visual?.position.y ?? 0;
        this.renderer = this.visual?.getComponentInChildren(MeshRenderer) ?? null;
        if (!this.renderer) return;
        this.originalMaterials = this.renderer.sharedMaterials.map(source => {
            if (!source) return null;
            if (this.bodyFinish && (source.name === this.bodyFinish.name || source.name === this.bodySlotName)) return this.bodyFinish;
            let shared = crowdMaterials.get(source);
            if (!shared) {
                const material = new Material();
                material.copy(source, { defines: { USE_INSTANCING: true } });
                material.name = source.name;
                shared = { material, users: 0 };
                crowdMaterials.set(source, shared);
            }
            shared.users++;
            this.sources.push(source);
            return shared.material;
        });
        this.renderer.sharedMaterials = this.originalMaterials;
        this.renderer.shadowCastingMode = MeshRenderer.ShadowCastingMode.ON;
    }

    start() {
        const animation = this.visual?.getComponent(SkeletalAnimation);
        const run = animation?.clips.find(clip => clip.name.endsWith('Run'));
        const state = run && animation?.getState(run.name);
        if (state && this.effect !== 'impact') {
            this.runState = state;
            state.wrapMode = AnimationClip.WrapMode.Loop;
            if (!this.fighting) {
                animation!.play(state.name);
                state.setTime(this.phase / (2 * Math.PI) * state.duration);
            }
        }
    }

    followTravel(dx: number, dz: number, dt: number) {
        if (dt <= 0 || this.fighting) return;
        const speed = Math.hypot(dx, dz) / dt;
        const cadence = this.runCadence * Math.min(2.2, speed * 2, 0.55 + speed * 0.17);
        this.strideRate += (cadence - this.strideRate) * (1 - Math.exp(-10 * dt));
        if (this.runState) this.runState.speed = this.strideRate;
        if (speed < 0.02) return;
        const forward = this.defender ? 1 : -1;
        const angle = Math.atan2(dx * forward, dz * forward) * 180 / Math.PI;
        const turn = ((angle - this.heading + 540) % 360 + 360) % 360 - 180;
        this.heading += turn * (1 - Math.exp(-14 * dt));
        this.node.setRotationFromEuler(0, (this.defender ? 180 : 0) + this.heading, 0);
    }

    faceOpponent(other: Node) {
        this.fighting = true;
        const p = this.node.position;
        const q = other.position;
        const yaw = Math.atan2(p.x - q.x, p.z - q.z) * 180 / Math.PI;
        this.heading = yaw - (this.defender ? 180 : 0);
        this.node.setRotationFromEuler(0, yaw, 0);
        const animation = this.visual?.getComponent(SkeletalAnimation);
        const strike = animation?.clips.find(c => c.name.endsWith('Strike'));
        if (animation && strike) {
            animation.getState(strike.name).wrapMode = AnimationClip.WrapMode.Loop;
            animation.crossFade(strike.name, 0.08);
        } else if (this.runState) this.runState.speed = 0.8;
    }

    resumeTravel() {
        this.fighting = false;
        if (this.runState) this.visual?.getComponent(SkeletalAnimation)?.crossFade(this.runState.name, 0.08);
    }

    markDefender() {
        this.defender = true;
        const body = this.originalMaterials.findIndex(m => m?.name.includes('NormieBlue'));
        if (body >= 0 && this.renderer) {
            if (!this.enemyBody) {
                this.enemyBody = new Material();
                this.enemyBody.initialize({ effectName: 'builtin-standard' });
                this.enemyBody.setProperty('roughness', 0.36);
            }
            this.enemyBody.setProperty('mainColor', this.enemyColor);
            this.renderer.setSharedMaterial(this.enemyBody, body);
            this.originalMaterials[body] = this.enemyBody;
        }
    }

    flash(offsetFromParent = 0) {
        this.gateOffset = this.bodySlotName ? offsetFromParent : 0;
        if (this.effect !== 'impact') this.beginEffect('flash');
    }

    burst() {
        if (this.effect === 'impact') return;
        this.visual?.getComponent(SkeletalAnimation)?.pause();
        this.beginEffect('impact');
    }

    private beginEffect(effect: 'flash' | 'impact') {
        this.effect = effect;
        this.elapsed = 0;
        if (this.renderer) {
            let material: Material;
            if (effect === 'flash' && this.bodySlotName && this.bodyFinish) {
                if (!this.gateCoat) {
                    this.gateCoat = new Material();
                    this.gateCoat.copy(this.bodyFinish);
                }
                material = this.gateCoat;
            } else material = this.getEffectMaterial();
            this.originalMaterials.forEach((original, i) => {
                const keepFace = effect === 'flash' && this.gateCoat && original !== this.bodyFinish;
                this.renderer!.setSharedMaterial(keepFace ? original : material, i);
            });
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
        if (this.visual && this.effect !== 'impact') {
            const period = this.runState?.duration || 0.48;
            this.phase += dt * this.strideRate * 2 * Math.PI / period;
            const strength = Math.min(1, this.strideRate);
            const lift = this.fighting ? 0 : (1 - Math.cos(this.phase * 2)) * 0.035 * strength;
            const p = this.visual.position;
            this.visual.setPosition(p.x, this.groundHeight + lift, p.z);
            const pitch = this.fighting ? -9 - Math.sin(this.phase) * 7 : -5 * strength;
            this.visual.setRotationFromEuler(pitch, 0, Math.sin(this.phase) * 4 * strength);
        }
        if (!this.effect) return;
        this.elapsed += dt;
        const flash = this.effect === 'flash';
        const t = Math.min(1, flash ? this.elapsed / 0.2 : Math.max(0, this.elapsed - this.impactHold) / Math.max(0.05, this.burstDuration));
        const pulse = Math.sin(Math.PI * t);
        const scale = flash && this.gateOffset ? 0.74 + 0.26 * t + 0.18 * pulse :
            flash ? 1 + 0.17 * pulse : (1 + 0.19 * Math.sin(Math.PI * Math.min(1, t * 2))) * (1 - t * t);
        if (this.visual && flash && this.gateOffset) {
            const p = this.visual.position;
            this.visual.setPosition(this.gateOffset * (1 - t) ** 2, p.y, p.z);
        }
        this.visual?.setScale(scale, scale, scale);
        if (flash) {
            this.tint.set(35 + 220 * pulse, 140 + 115 * pulse, 255, 255);
            if (this.gateCoat) {
                this.coatResponse.y = pulse;
                this.gateCoat.setProperty('coatResponse', this.coatResponse);
            }
        } else {
            const color = Math.min(1, this.elapsed / 0.11);
            const r = this.defender ? (255 + this.enemyColor.r) / 2 : 174;
            const g = this.defender ? (255 + this.enemyColor.g) / 2 : 210;
            const b = this.defender ? (255 + this.enemyColor.b) / 2 : 255;
            this.tint.set(255 + (r - 255) * color, 255 + (g - 255) * color,
                255 + (b - 255) * color, 255 * (1 - t * t));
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
        this.enemyBody?.destroy();
        this.gateCoat?.destroy();
        this.effectMaterial?.destroy();
        for (const source of this.sources) {
            const shared = crowdMaterials.get(source)!;
            if (--shared.users === 0) {
                crowdMaterials.delete(source);
                shared.material.destroy();
            }
        }
    }
}
