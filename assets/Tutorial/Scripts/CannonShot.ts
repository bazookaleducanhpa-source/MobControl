import { _decorator, Animation, AnimationClip, AnimationState, Camera, Color, Component, director, Director, instantiate, Label, Material, Mesh, MeshRenderer, primitives, utils, tween, Tween, SkeletalAnimation, SphereCollider, Node, Prefab, Texture2D, Vec3, Vec4, input, Input, EventTouch } from 'cc';
import { PushBlock } from './PushBlock';
import { GateMultiplier } from './GateMultiplier';
import { EnemyBase } from './EnemyBase';
import { MobStride } from './MobStride';
import { MuzzleBlast } from './MuzzleBlast';
import { ChampionThrusters } from './ChampionThrusters';
import { CannonSwipeHint } from './CannonSwipeHint';
import { AudioClip, AudioSource } from 'cc';

const { ccclass, property } = _decorator;
const shootClip = 'PVP Cannon - Big Bertha - Shoot Mob';

@ccclass('TutorialLane')
class TutorialLane {
    @property(Node) gate: Node | null = null;
    @property(PushBlock) block: PushBlock | null = null;
    @property(EnemyBase) base: EnemyBase | null = null;
    @property({ visible: false }) multiplier = 2; // Fallback for scenes saved before GateMultiplier.
    gateSettings: GateMultiplier | null = null;
    pulse: Animation | null = null;
    readonly lastGate = new Vec3();
}

class MovingMob {
    opponent: MovingMob | null = null;
    health = 2;
    readonly stride: MobStride | null;
    readonly radius: number;
    readonly laneBias = (Math.random() - 0.5) * 1.8;
    readonly cruise = 0.94 + Math.random() * 0.12;
    readonly laneX: number;
    readonly frameStart = new Vec3();
    pace = 1;
    sideStep = 0;
    lateralSpeed = 0;

    constructor(readonly node: Node, defaultRadius = 0.235) {
        const sphere = node.getComponent(SphereCollider);
        this.radius = sphere ? sphere.radius * node.worldScale.x : defaultRadius;
        this.stride = node.getComponent(MobStride);
        this.laneX = node.position.x + this.laneBias;
        this.frameStart.set(node.position);
    }

    steer(desired: number, dt: number) {
        this.lateralSpeed += (desired - this.lateralSpeed) * (1 - Math.exp(-9 * dt));
        return this.node.position.x + this.lateralSpeed * dt;
    }
}

class Runner extends MovingMob {
    champion = false;
    nextHit = 0;
    championAnimation: SkeletalAnimation | null = null;
    championRun: AnimationState | null = null;
    recovering = false;
    jets: Node[] = [];
    thrust = 0;
    jetPhase = 0;
    // Each runner chooses a point on the front, flank or back of the tower.
    readonly approach = Math.random();
    readonly flank = Math.random() < 0.5 ? -1 : 1;
    target: EnemyBase | null = null;
    private stage = 0;
    readonly waypoint = new Vec3();

    aimAt(base: EnemyBase) {
        if (base !== this.target) {
            this.target = base;
            this.stage = 0;
        }
        const center = base.node.worldPosition;
        const p = this.node.position;
        if (this.approach < 0.34) {
            this.waypoint.set(center.x + this.flank * this.approach / 0.34 * 0.85, 0, center.z + 0.85);
            return;
        }
        const x = center.x + this.flank * 1.13;
        const rear = this.approach > 0.78;
        const z = rear ? center.z - 1.14 : center.z + 0.82 - (this.approach - 0.34) * 3.7;
        if (this.stage === 0 && Math.hypot(p.x - x, p.z - center.z - 1.27) < 0.22) this.stage++;
        if (this.stage === 1 && rear && Math.hypot(p.x - x, p.z - z) < 0.22) this.stage++;
        if (this.stage === 0) this.waypoint.set(x, 0, center.z + 1.27);
        else if (rear && this.stage === 1) this.waypoint.set(x, 0, z);
        else this.waypoint.set(center.x + this.flank * (rear ? 0.5 : 0.85), 0, rear ? center.z - 0.9 : z);
    }

    constructor(node: Node, readonly crossed = new Set<Node>(), defaultRadius?: number) {
        super(node, defaultRadius);
    }
}

// Read the whole formation before moving anyone, so both sides of a contact react together.
function spaceFormation<T extends MovingMob>(formation: Set<T>, direction: number) {
    const ordered = Array.from(formation).sort((a, b) => direction * (b.node.position.z - a.node.position.z));
    let maxRadius = 0;
    for (const mob of ordered) maxRadius = Math.max(maxRadius, mob.radius);
    for (let i = 0; i < ordered.length; i++) {
        const rear = ordered[i];
        const p = rear.node.position;
        rear.pace = 1;
        rear.sideStep = 0;
        for (let j = i - 1; j >= 0; j--) {
            const front = ordered[j];
            const q = front.node.position;
            const dz = Math.abs(p.z - q.z);
            if (dz >= rear.radius + maxRadius) break;
            const spacing = rear.radius + front.radius;
            if (Math.abs(p.y - q.y) > spacing) continue;
            const dx = p.x - q.x;
            const distance = Math.hypot(dx, dz);
            if (distance >= spacing) continue;
            const pressure = 1 - distance / spacing;
            const push = (dx === 0 ? Math.sign(rear.laneBias - front.laneBias) : Math.sign(dx)) * pressure;
            rear.sideStep += push;
            front.sideStep -= push;
            rear.pace = Math.min(rear.pace, 1 - 0.42 * pressure);
            if (front.opponent) rear.pace = Math.min(rear.pace, Math.max(0, 1 - pressure * 4));
        }
    }
    return ordered;
}

@ccclass('CannonShot')
export class CannonShot extends Component {
    @property(Node) currentMap: Node | null = null;
    @property(Node) nextMap: Node | null = null;
    @property([Node]) clearGroups: Node[] = [];
    @property([TutorialLane]) nextLanes: TutorialLane[] = [];
    @property([Node]) nextDividers: Node[] = [];
    @property(Node) nextEntry: Node | null = null;
    @property(Node) nextExit: Node | null = null;
    @property(Node) nextSplitter: Node | null = null;
    @property(Node) splitter: Node | null = null;
    @property(Node) portalEntry: Node | null = null;
    @property(Node) portalExit: Node | null = null;
    @property({ min: 1 }) towerDamage = 1;
    @property muzzleLighting = false;
    private portalAngle = 0;
    @property(AudioClip) battleMusic: AudioClip | null = null;
    @property([AudioClip]) shotSounds: AudioClip[] = [];
    @property([AudioClip]) gateSounds: AudioClip[] = [];
    @property([AudioClip]) impactSounds: AudioClip[] = [];
    @property(AudioClip) chargedSound: AudioClip | null = null;
    @property(AudioClip) defeatSound: AudioClip | null = null;
    private musicSource: AudioSource | null = null;
    private effectsSource: AudioSource | null = null;
    private readonly soundTimes = new Map<string, number>();

    private playSound(group: string, clips: AudioClip[], volume: number, interval = 0) {
        if (!clips.length) return;
        const now = Date.now() / 1000;
        if (now - (this.soundTimes.get(group) ?? -Infinity) < interval) return;
        this.soundTimes.set(group, now);
        this.effectsSource ??= this.node.addComponent(AudioSource);
        this.effectsSource.playOneShot(clips[Math.floor(Math.random() * clips.length)], volume);
    }

    private startMusic() {
        if (!this.battleMusic) return;
        if (!this.musicSource) {
            this.musicSource = this.node.addComponent(AudioSource);
            this.musicSource.clip = this.battleMusic;
            this.musicSource.loop = true;
            this.musicSource.volume = 0.22;
        }
        if (!this.musicSource.playing) this.musicSource.play();
    }

    @property(Node)
    aimRoot: Node | null = null;

    @property(Node)
    muzzle: Node | null = null;

    @property(Prefab)
    mobPrefab: Prefab | null = null;
    @property(Prefab)
    enemyPrefab: Prefab | null = null;

    @property(Node)
    gate: Node | null = null;

    @property(PushBlock)
    pushBlock: PushBlock | null = null;

    @property(EnemyBase)
    enemyBase: EnemyBase | null = null;

    @property(Node)
    resultPanel: Node | null = null;

    @property([TutorialLane])
    lanes: TutorialLane[] = [];
    @property([Node])
    dividers: Node[] = [];

    @property({ min: 0.1, tooltip: 'Mobs fired per second while holding the cannon.' })
    shotsPerSecond = 3.33;

    @property({ min: 0.25 })
    rageChargeSeconds = 5;

    @property(Prefab)
    championPrefab: Prefab | null = null;

    @property({ min: 0.01 })
    championModelScale = 1;

    @property({ min: 0, step: 0.1, tooltip: 'Champion travel speed in world units per second on an open lane.' })
    championMoveSpeed = 4;

    @property({ min: 0.1, step: 0.05, tooltip: 'Attack animation speed multiplier. 1 plays the original clip speed.' })
    championAttackSpeed = 0.8;

    @property({ min: 0, step: 0.05, tooltip: 'Seconds to wait after a champion slash before starting the next one.' })
    championAttackCooldown = 0.35;

    private swipeHint: CannonSwipeHint | null = null;

    @property(Material) championArmor: Material | null = null;
    private readonly armorVariants = new Map<Material, Material>();
    private thrusters: ChampionThrusters | null = null;

    private rage = 0;
    private rageGauge: Node | null = null;
    private rageFill: Node | null = null;
    private rageBox: Mesh | null = null;
    private gaugeBolt: Mesh | null = null;
    private rageMaterials: Material[] = [];
    @property(Material) chargedHull: Material | null = null;
    private blueHull: Material | null = null;
    private hullFinish: Material | null = null;
    private shaderWarmup: Node | null = null;
    private readyChampion: Runner | null = null;
    private tread: MeshRenderer | null = null;
    private worldCamera: Camera | null = null;
    @property(Texture2D) muzzleFlashAtlas: Texture2D | null = null;
    private muzzleBlast: MuzzleBlast | null = null;
    private readonly treadUV = new Vec4(1, 1, 0, 0);
    private charged = false;
    private goldHalo: Node | null = null;
    private readonly goldRays: Node[] = [];
    private haloMesh: Mesh | null = null;
    private smokeMesh: Mesh | null = null;
    private smokeMaterial: Material | null = null;
    private readonly smokePuffs = new Set<Node>();

    private readonly blocks = new Set<PushBlock>();
    private readonly players = new Set<Runner>();
    private sparkMesh: Mesh | null = null;
    private starMesh: Mesh | null = null;
    private readonly clashColors: Material[] = [];
    private readonly droplets = new Set<Node>();
    private readonly freeEffects = new Map<Material, Node[]>();
    private readonly effectNodes = new Set<Node>();
    private readonly enemies = new Set<MovingMob>();
    private readonly standing = new Set<EnemyBase>();
    private wavesStarted = false;
    // Ground footprint of the cannon mesh, relative to its sliding mount.
    private readonly cannonCenter = new Vec3(0, 0, -0.08);
    private readonly cannonHalfSize = new Vec3(1.04, 0, 1.02);
    private readonly nextPosition = new Vec3();

    private firingAnimation: SkeletalAnimation | null = null;
    private activeTouch: number | null = null;
    private firing = false;
    private shotProgress = 0;
    private touchStartX = 0;
    private cannonStartX = 0;
    private shotIndex = 0;
    private readonly laneOffsets = [0, -0.38, 0.38, -0.18, 0.18];

    onLoad() {
        this.firingAnimation = this.getComponent(SkeletalAnimation);
        if (this.firingAnimation) this.firingAnimation.useBakedAnimation = false;
    }

    start() {
        const parts = this.getComponentsInChildren(MeshRenderer);
        const hull = parts.find(r => r.node.name === '3D_CannonStronger_MESH');
        this.blueHull = hull?.getSharedMaterial(0) ?? null;
        if (hull && this.chargedHull) this.hullFinish = hull.getMaterialInstance(0);
        this.worldCamera = this.node.scene?.getChildByName('Main Camera')?.getComponent(Camera) ?? null;
        this.tread = parts.find(r => r.node.name === '3D_CannonStronger_Wheels_MESH') ?? null;
        for (const renderer of [hull, this.tread]) {
            if (!renderer) continue;
            renderer.shadowCastingMode = MeshRenderer.ShadowCastingMode.ON;
        }
        this.createRageGauge();
        this.createEffectMeshes();
        if (this.muzzle && this.worldCamera && this.muzzleFlashAtlas) {
            this.muzzleBlast = new MuzzleBlast(this.muzzle, this.worldCamera, this.muzzleFlashAtlas, this.muzzleLighting);
        }
        const bounds = hull?.model?.worldBounds;
        if (bounds) {
            Vec3.subtract(this.cannonCenter, bounds.center, (this.aimRoot ?? this.node).worldPosition);
            this.cannonHalfSize.set(bounds.halfExtents);
            this.warmBattleShaders(bounds.center);
            if (this.worldCamera && this.node.scene) this.swipeHint = new CannonSwipeHint(this.node.scene, this.worldCamera);
        }
        if (bounds && this.championPrefab && this.node.scene) {
            // Draw the actual skinned model once inside the opaque hull, before the first shot.
            this.readyChampion = this.createChampion(this.node.scene, bounds.center);
            this.readyChampion?.node.setScale(0.001, 0.001, 0.001);
        }
        director.once(Director.EVENT_AFTER_DRAW, this.finishWarmup, this);
        this.bindLanes();
    }

    private bindLanes() {
        this.blocks.clear();
        this.standing.clear();
        if (!this.lanes.length) {
            const lane = new TutorialLane();
            lane.gate = this.gate;
            lane.block = this.pushBlock;
            lane.base = this.enemyBase;
            this.lanes.push(lane);
        }
        for (const lane of this.lanes) {
            if (lane.block) this.blocks.add(lane.block);
            if (lane.gate) lane.lastGate.set(lane.gate.worldPosition);
            lane.gateSettings = lane.gate?.getComponent(GateMultiplier) ?? null;
            lane.pulse = lane.gate?.getComponentInChildren(Animation) ?? null;
            const state = lane.pulse?.getState('GateMultiply');
            if (state) state.wrapMode = AnimationClip.WrapMode.Normal;
            if (lane.base && !this.standing.has(lane.base)) {
                for (const renderer of lane.base.node.getComponentsInChildren(MeshRenderer)) {
                    if (renderer !== lane.base.healthDisplay) renderer.shadowCastingMode = MeshRenderer.ShadowCastingMode.ON;
                }
                this.standing.add(lane.base);
            }
        }

    }
    
    onEnable() {
        if (this.wavesStarted) {
            for (const base of this.standing) this.startWaves(base);
        }
        input.on(Input.EventType.TOUCH_START, this.beginFire, this);
        input.on(Input.EventType.TOUCH_END, this.releaseTouch, this);
        input.on(Input.EventType.TOUCH_CANCEL, this.cancelTouch, this);
        input.on(Input.EventType.TOUCH_MOVE, this.aim, this);
    }

    onDisable() {
        this.musicSource?.stop();
        this.swipeHint?.destroy();
        this.swipeHint = null;
        input.off(Input.EventType.TOUCH_START, this.beginFire, this);
        input.off(Input.EventType.TOUCH_END, this.releaseTouch, this);
        input.off(Input.EventType.TOUCH_CANCEL, this.cancelTouch, this);
        input.off(Input.EventType.TOUCH_MOVE, this.aim, this);
        this.endFire();
        this.muzzleBlast?.stop();
        this.rage = 0;
        this.refreshRage();
        for (const base of this.standing) base.stopWaves();
        for (const runner of this.players) this.impact(runner.node);
        for (const enemy of this.enemies) this.impact(enemy.node);
        this.players.clear();
        this.enemies.clear();
    }

    aim(event: EventTouch) {
        if (this.activeTouch === null || event.getID() !== this.activeTouch) return;
        const mount = this.aimRoot ?? this.node;
        const { y, z } = mount.position;
        const dragX = (event.getLocation().x - this.touchStartX) * 0.02;
        const nextX = this.clampAim(this.cannonStartX + dragX, mount);
        if (Math.abs(nextX - this.cannonStartX) > .25 && this.swipeHint) {
            this.swipeHint.destroy();
            this.swipeHint = null;
        }
        const distance = nextX - mount.position.x;
        this.treadUV.w = (this.treadUV.w + distance * 2) % 1;
        this.tread?.getMaterialInstance(0)?.setProperty('tilingOffset', this.treadUV);
        mount.setPosition(nextX, y, z);
    }

    private clampAim(x: number, mount: Node) {
        const camera = this.worldCamera;
        const gauge = this.rageGauge;
        let left = -3, right = 3;
        if (camera && gauge) {
            // Project the rail at the near edge of the chassis, where the view is narrowest.
            const w = camera.camera.width;
            const p = this.nextPosition.set(mount.worldPosition);
            p.x -= mount.position.x;
            p.y += gauge.position.y;
            p.z += this.cannonCenter.z + this.cannonHalfSize.z;
            const center = camera.worldToScreen(p).x;
            p.x++;
            const pixelsPerUnit = camera.worldToScreen(p).x - center;
            if (pixelsPerUnit > 0) {
                left = Math.max(left, (w * .015 - center) / pixelsPerUnit - gauge.position.x + .22);
                right = Math.min(right, (w * .985 - center) / pixelsPerUnit - Math.max(this.cannonHalfSize.x, 1.06));
            }
        }
        return left <= right ? Math.max(left, Math.min(right, x)) : (left + right) / 2;
    }

    beginFire(event: EventTouch) {
        this.startMusic();
        if (this.charged && this.touchesGauge(event)) {
            this.summonIfCharged();
            return;
        }
        if (this.activeTouch !== null) return;
        this.activeTouch = event.getID();
        this.touchStartX = event.getLocation().x;
        this.cannonStartX = (this.aimRoot ?? this.node).position.x;
        this.scheduleOnce(this.startBurst, 0.15);
    }

    private touchesGauge(event: EventTouch) {
        if (!this.rageGauge || !this.worldCamera) return false;
        const gauge = this.rageGauge.worldMatrix;
        const lo = Vec3.transformMat4(new Vec3(), new Vec3(-0.40, -0.82, 0), gauge);
        const hi = Vec3.transformMat4(new Vec3(), new Vec3(0.40, 0.82, 0), gauge);
        this.worldCamera.worldToScreen(lo, lo);
        this.worldCamera.worldToScreen(hi, hi);
        const p = event.getLocation();
        return p.x >= Math.min(lo.x, hi.x) && p.x <= Math.max(lo.x, hi.x)
            && p.y >= Math.min(lo.y, hi.y) && p.y <= Math.max(lo.y, hi.y);
    }

    private startBurst() {
        if (this.activeTouch === null) return;
        if (!this.wavesStarted) {
            this.wavesStarted = true;
            for (const base of this.standing) this.startWaves(base);
        }
        this.firing = true;
        this.shotProgress = 0;
        this.fireOnce();
    }

    private releaseTouch(event: EventTouch) {
        if (event.getID() !== this.activeTouch) return;
        this.endFire();
        this.summonIfCharged();
    }

    private cancelTouch(event: EventTouch) {
        if (event.getID() === this.activeTouch) this.endFire();
    }

    endFire() {
        this.activeTouch = null;
        this.firing = false;
        this.unschedule(this.startBurst);
    }
    fireOnce() {
        if (!this.muzzle || !this.mobPrefab || !this.node.scene) return;
        const mob = instantiate(this.mobPrefab);
        mob.setParent(this.node.scene);
        const muzzle = this.muzzle.worldPosition;
        this.playShot(muzzle, false);
        mob.setPosition(muzzle.x + this.laneOffsets[this.shotIndex], muzzle.y, muzzle.z);
        this.shotIndex = (this.shotIndex + 1) % this.laneOffsets.length;
        this.players.add(new Runner(mob));
    }

    private playShot(position: Readonly<Vec3>, champion: boolean) {
        this.playSound('shot', this.shotSounds, champion ? 0.7 : 0.45, 0.045);
        this.firingAnimation?.play(shootClip);
        this.muzzleBlast?.emit(position, champion);
        const scene = this.node.scene;
        if (!scene) return;
        for (let i = 0; i < 4 && this.smokePuffs.size < 36; i++) {
            const material = this.smokeMaterial!;
            const puff = this.takeEffect(scene, this.smokeMesh!, material);
            puff.name = 'MuzzleSmoke';
            this.smokePuffs.add(puff);
            const side = (i - 1.5) * 0.14;
            puff.setPosition(position.x + side, position.y + 0.12, position.z - 0.24);
            puff.setScale(0.10, 0.10, 0.10);
            tween(puff).to(0.13, {
                position: new Vec3(position.x + side * 1.9, position.y + 0.08, position.z - 0.48),
                scale: new Vec3(0.49, 0.37, 0.49),
            }).to(0.21, {
                position: new Vec3(position.x + side * 2.5, position.y + 0.36, position.z - 0.85),
                scale: new Vec3(0.015, 0.015, 0.015),
            }).call(() => {
                this.smokePuffs.delete(puff);
                this.recycleEffect(puff, material);
            }).start();
        }
    }

    private createRageGauge() {
        const mount = this.aimRoot ?? this.node;
        this.rageGauge = new Node('RageGauge');
        this.rageGauge.setParent(mount);
        this.rageGauge.setPosition(-1.34, 0.62, 0.28);
        this.rageGauge.setRotationFromEuler(-56, 0, 0);
        this.rageGauge.setScale(1.08, 1.22, 1);
        const positions = [0, 0, 0];
        const indices: number[] = [];
        for (let i = 0; i < 32; i++) {
            const angle = Math.PI * 2 * i / 32;
            const y = Math.sin(angle);
            positions.push(Math.cos(angle) * 0.5, y * 0.13 + (y >= 0 ? 0.37 : -0.37), 0);
            indices.push(0, i + 1, (i + 1) % 32 + 1);
        }
        this.rageBox = utils.createMesh({ positions, indices });
        for (const color of [new Color(221, 234, 246), new Color(29, 35, 58), new Color(41, 219, 252), new Color(255, 195, 32)]) {
            const material = new Material();
            material.initialize({ effectName: 'builtin-unlit' });
            material.setProperty('mainColor', color);
            this.rageMaterials.push(material);
        }
        const rim = this.clashPart(this.rageGauge, this.rageBox, this.rageMaterials[1]);
        rim.setScale(0.37, 1.39, 1);
        const bezel = this.clashPart(this.rageGauge, this.rageBox, this.rageMaterials[0]);
        bezel.setPosition(0, 0, 0.025);
        bezel.setScale(0.31, 1.31, 1);
        const track = this.clashPart(this.rageGauge, this.rageBox, this.rageMaterials[1]);
        track.setPosition(0, 0, 0.052);
        track.setScale(0.25, 1.24, 1);
        this.haloMesh = utils.createMesh(primitives.torus(1.12, 0.018));
        this.goldHalo = this.clashPart(mount, this.haloMesh, this.rageMaterials[3]);
        this.goldHalo.name = 'Charged Cannon Halo';
        this.goldHalo.setPosition(0, 0.09, -0.09);
        for (let i = 0; i < 6; i++) {
            const angle = (i + 0.35) * Math.PI / 3;
            const ray = this.clashPart(this.goldHalo, this.rageBox, this.rageMaterials[3]);
            ray.name = 'Charge Ray';
            ray.setPosition(Math.cos(angle) * 1.33, 0.24, Math.sin(angle) * 1.33);
            ray.setRotationFromEuler(-56, 0, i * 60 + 65);
            this.goldRays.push(ray);
        }
        this.goldHalo.active = false;
        this.rageFill = this.clashPart(this.rageGauge, this.rageBox, this.rageMaterials[2]);
        this.gaugeBolt = utils.createMesh({
            positions: [-0.035, 0.11, 0, 0.081, 0.11, 0, 0.018, 0.008, 0,
                0.083, 0.008, 0, -0.052, -0.14, 0, -0.014, -0.029, 0, -0.084, -0.029, 0],
            indices: [0, 2, 1, 0, 6, 2, 6, 5, 2, 5, 4, 2, 2, 4, 3],
        });
        const bolt = this.clashPart(this.rageGauge, this.gaugeBolt, this.rageMaterials[1]);
        bolt.setPosition(0, -0.36, 0.105);
        this.refreshRage();
    }

    private refreshRage() {
        const fill = this.rageFill;
        if (!fill) return;
        const full = this.rage >= 1;
        fill.active = this.rage > 0;
        if (this.goldHalo) this.goldHalo.active = full;
        fill.setPosition(0, (this.rage - 1) * 0.6, 0.085);
        fill.setScale(0.21, 1.2 * this.rage, 0.028);
        if (full !== this.charged) {
            this.charged = full;
            if (full && this.chargedSound) this.playSound('charged', [this.chargedSound], 0.65);
            this.applyHullFinish(full ? this.chargedHull : this.blueHull);
            fill.getComponent(MeshRenderer)?.setSharedMaterial(this.rageMaterials[full ? 3 : 2], 0);
        }
        if (full) {
            const pulse = (1 + Math.sin(performance.now() / 75)) / 2;
            this.goldHalo?.setScale(1.05 + pulse * 0.18, 1, 1.05 + pulse * 0.18);
            for (let i = 0; i < this.goldRays.length; i++) {
                this.goldRays[i].setScale(0.055, 0.30 + 0.21 * (i % 2 ? pulse : 1 - pulse), 1);
            }
        }
    }

    private applyHullFinish(enamel: Material | null) {
        if (!this.hullFinish || !enamel) return;
        for (const property of ['mainTexture', 'metallic', 'roughness']) {
            const value = enamel.getProperty(property);
            if (typeof value === 'number' || value instanceof Texture2D) this.hullFinish.setProperty(property, value);
        }
    }

    private warmBattleShaders(position: Readonly<Vec3>) {
        const root = this.shaderWarmup = new Node('BattleShaderWarmup');
        root.setParent(this.node.scene);
        root.setWorldPosition(position);
        root.setScale(.001, .001, .001);
        if (this.mobPrefab) {
            // Submit the baked crowd shader and its gate/impact variant inside the cannon.
            const runner = instantiate(this.mobPrefab);
            runner.setParent(root);
            const flashing = instantiate(this.mobPrefab);
            flashing.setParent(root);
            flashing.getComponent(MobStride)?.flash();
        }
        this.clashPart(root, this.smokeMesh!, this.smokeMaterial!);
        this.clashPart(root, this.starMesh!, this.clashColors[0]);
        this.clashPart(root, this.sparkMesh!, this.clashColors[2]);
    }

    private finishWarmup() {
        this.shaderWarmup?.destroy();
        this.shaderWarmup = null;
        if (this.readyChampion) this.readyChampion.node.active = false;
        this.muzzleBlast?.finishWarmup();
    }

    private summonIfCharged() {
        if (!this.charged || !this.summonChampion()) return;
        this.rage = 0;
        this.refreshRage();
    }

    private summonChampion() {
        if (!this.muzzle || !this.node.scene) return false;
        const position = this.muzzle.worldPosition;
        const runner = this.readyChampion ?? this.createChampion(this.node.scene, position);
        if (!runner) return false;
        if (this.readyChampion) {
            this.readyChampion = null;
            const scale = this.championModelScale;
            runner.node.setScale(scale, scale, scale);
            runner.node.setWorldPosition(position);
            runner.node.active = true;
            runner.frameStart.set(runner.node.position);
        }
        this.players.add(runner);
        this.playShot(position, true);
        return true;
    }

    private createChampion(parent: Node, position: Readonly<Vec3>) {
        const prefab = this.championPrefab ?? this.mobPrefab;
        if (!prefab) return null;
        const mob = instantiate(prefab);
        mob.name = 'Champion';
        mob.setParent(parent);
        mob.setWorldPosition(position);
        const scale = this.championPrefab ? this.championModelScale : 1.9;
        mob.setScale(scale, scale, scale);
        const runner = new Runner(mob, undefined, 0.52);
        if (this.championPrefab) {
            const animation = runner.championAnimation = mob.getComponent(SkeletalAnimation) ?? mob.getComponentInChildren(SkeletalAnimation);
            if (animation) {
                this.thrusters ??= new ChampionThrusters();
                runner.jets = this.thrusters.attach(animation);
            }
            const runClip = animation?.clips.find(clip => /run/i.test(clip.name));
            const run = runner.championRun = runClip && animation ? animation.getState(runClip.name) : null;
            if (run) {
                run.wrapMode = AnimationClip.WrapMode.Loop;
                animation!.play(run.name);
                run.setTime(Math.random() * run.duration);
            }
            for (const renderer of mob.getComponentsInChildren(MeshRenderer)) {
                renderer.shadowCastingMode = MeshRenderer.ShadowCastingMode.ON;
                if (this.championArmor) this.applyArmor(renderer, this.championArmor);
            }
        }
        runner.champion = true;
        runner.health = 16;
        return runner;
    }

    private applyArmor(renderer: MeshRenderer, finish: Material) {
        renderer.sharedMaterials.forEach((source, slot) => {
            if (!source) return;
            let armor = this.armorVariants.get(source);
            if (!armor) {
                const tint = source.getProperty('albedoScale');
                if (!(tint instanceof Vec3)) return;
                const roughness = source.getProperty('roughness');
                armor = new Material();
                armor.copy(finish);
                armor.name = source.name;
                armor.setProperty('armorTint', new Vec4(tint.x, tint.y, tint.z, typeof roughness === 'number' ? roughness : .5));
                this.armorVariants.set(source, armor);
            }
            renderer.setSharedMaterial(armor, slot);
        });
    }

    private runnerSpeed(runner: Runner) {
        return runner.champion ? Math.max(0, this.championMoveSpeed) : Math.max(0, runner.stride?.runSpeed ?? 4) * runner.cruise;
    }

    private updateChampionMotion(runner: Runner, dt: number) {
        if (dt <= 0) return;
        const p = runner.node.position;
        const speed = runner.opponent ? 0 : Math.hypot(p.x - runner.frameStart.x, p.z - runner.frameStart.z) / dt;
        if (runner.championRun) {
            const cadence = speed / 4;
            runner.championRun.speed += (cadence - runner.championRun.speed) * (1 - Math.exp(-14 * dt));
        }
        const target = Math.min(1, speed / 3);
        runner.thrust += (target - runner.thrust) * (1 - Math.exp(-20 * dt));
        runner.jetPhase = (runner.jetPhase + dt * 24) % (Math.PI * 2);
        for (let i = 0; i < runner.jets.length; i++) {
            const jet = runner.jets[i];
            jet.active = runner.thrust > .035;
            if (!jet.active) continue;
            const pulse = Math.sin(runner.jetPhase + i * 2.1);
            const width = .0195 * Math.sqrt(runner.thrust) * (1 - .035 * pulse);
            jet.setScale(width, width, .019 * runner.thrust * (1 + .09 * pulse));
        }
    }

    private startWaves(base: EnemyBase) {
        base.startWaves((offsetX, leadsWave) => {
            const prefab = this.enemyPrefab ?? this.mobPrefab;
            if (!prefab || !this.node.scene) return;
            const enemy = instantiate(prefab);
            enemy.setParent(this.node.scene);
            const spawn = base.node.worldPosition;
            enemy.setPosition(spawn.x + offsetX, 0, spawn.z + 0.91);
            if (leadsWave && this.enemyPrefab) enemy.setScale(1.75, 1.75, 1.75);
            enemy.setRotationFromEuler(0, 180, 0);
            const moving = new MovingMob(enemy);
            if (leadsWave && this.enemyPrefab) moving.health = 4;
            moving.stride?.markDefender();
            this.enemies.add(moving);
        });
    }

    update(dt: number) {
        if (this.portalEntry && this.portalExit) {
            this.portalAngle = (this.portalAngle + 130 * dt) % 360;
            this.portalEntry.setRotationFromEuler(0, this.portalAngle, 0);
            this.portalExit.setRotationFromEuler(0, -this.portalAngle, 0);
        }
        const mount = this.aimRoot ?? this.node;
        this.swipeHint?.update(dt, mount.worldPosition, this.cannonCenter, this.cannonHalfSize);
        this.muzzleBlast?.update(dt);
        // Short steps keep opposing runners from skipping over each other at low frame rates.
        const elapsed = Math.min(dt, 0.25);
        if (this.activeTouch !== null) {
            this.rage = Math.min(1, this.rage + elapsed / Math.max(0.25, this.rageChargeSeconds));
        }
        if (this.activeTouch !== null || this.charged) this.refreshRage();
        if (this.firing) {
            this.shotProgress += elapsed * Math.max(0.1, this.shotsPerSecond);
            while (this.shotProgress >= 1) {
                this.fireOnce();
                this.shotProgress--;
            }
        }
        let fastest = 0;
        for (const mob of this.players) {
            mob.frameStart.set(mob.node.position);
            fastest = Math.max(fastest, this.runnerSpeed(mob));
        }
        for (const mob of this.enemies) {
            mob.frameStart.set(mob.node.position);
            fastest = Math.max(fastest, mob.stride?.enemyRunSpeed ?? 2.6);
        }
        const steps = Math.ceil(elapsed * Math.max(60, fastest / 0.18));
        for (let i = 0; i < steps && this.enabledInHierarchy; i++) {
            this.advance(elapsed / steps, i / steps, (i + 1) / steps);
        }
        for (const group of [this.enemies, this.players]) {
            for (const mob of group) {
                const p = mob.node.position;
                mob.stride?.followTravel(p.x - mob.frameStart.x, p.z - mob.frameStart.z, elapsed);
            }
        }
        for (const lane of this.lanes) {
            if (lane.gate) lane.lastGate.set(lane.gate.worldPosition);
        }
        for (const runner of this.players) {
            if (runner.champion) this.updateChampionMotion(runner, elapsed);
        }
    }

    private advance(dt: number, from: number, to: number) {
        for (const block of this.blocks) if (block.enabledInHierarchy) {
            block.advance(dt);
            if (!this.pushFormation(block, false)) block.rebound(dt);
            else this.pushFormation(block, true);
        }
        const mount = (this.aimRoot ?? this.node).worldPosition;
        const finish = mount.z + this.cannonCenter.z;
        for (const enemy of spaceFormation(this.enemies, 1)) {
            if (enemy.opponent) continue;
            const p = enemy.node.position;
            const speed = Math.max(0, enemy.stride?.enemyRunSpeed ?? 2.6) * enemy.cruise;
            const step = speed * dt;
            const forwardZ = Math.min(finish, p.z + step * enemy.pace);
            let goalX = p.z > finish - 4 ? mount.x + this.cannonCenter.x + enemy.laneBias : enemy.laneX;
            let nearest = 2.3 ** 2;
            let blocked = false;
            for (const player of this.players) {
                const q = player.node.position;
                const distance = (q.x - p.x) ** 2 + (q.z - p.z) ** 2;
                if (player.opponent && distance <= (player.radius + enemy.radius) ** 2) blocked = true;
                if (q.z >= p.z - 0.2 && distance < nearest) {
                    goalX = q.x;
                    nearest = distance;
                }
            }
            if (blocked) continue;
            const steer = Math.max(-speed * 0.8, Math.min(speed * 0.8, (goalX - p.x) * 1.8));
            const { x, z } = this.walk(enemy, steer + this.spreadSpeed(enemy, speed), forwardZ, dt);
            enemy.node.setPosition(x, Math.max(0, p.y - dt * 3), z);
            const dx = Math.max(0, Math.abs(x - mount.x - this.cannonCenter.x) - this.cannonHalfSize.x);
            const dz = Math.max(0, Math.abs(z - finish) - this.cannonHalfSize.z);
            if (dx * dx + dz * dz <= enemy.radius * enemy.radius) {
                this.finishMatch(false);
                return;
            }
        }

        // Copies enter the next simulation step alongside their parent.
        for (const runner of spaceFormation(this.players, -1)) {
            const mob = runner.node;
            if (runner.opponent) {
                this.fight(runner, runner.opponent, dt);
                continue;
            }
            if (runner.recovering) runner.nextHit = Math.max(0, runner.nextHit - dt);
            const p = mob.position;
            const base = runner.target && this.standing.has(runner.target) ? runner.target : this.nearestBase(p.x);
            if (!base) return;
            const target = base.node.worldPosition;
            const speed = this.runnerSpeed(runner);
            const step = speed * dt;
            let z = p.z - step * runner.pace;
            let lateral = this.spreadSpeed(runner, speed);
            if (p.z < target.z + 4.8) {
                runner.aimAt(base);
                const dx = runner.waypoint.x - p.x;
                const dz = runner.waypoint.z - p.z;
                const distance = Math.hypot(dx, dz);
                const fraction = Math.min(1, step * runner.pace / Math.max(0.001, distance));
                lateral += dx * fraction / dt;
                z = p.z + dz * fraction;
            }
            const travel = speed > 0 ? this.walk(runner, lateral, z, dt) : p;
            const x = travel.x;
            z = travel.z;
            const oldZ = p.z;
            const oldX = p.x;
            if (runner.champion && !runner.stride && Math.hypot(x - oldX, z - oldZ) > 0.001) {
                mob.setRotationFromEuler(0, Math.atan2(oldX - x, oldZ - z) * 180 / Math.PI, 0);
            }
            mob.setPosition(x, Math.max(0, p.y - dt * 5.4), z);
            let hitTower: EnemyBase | null = null;
            for (const tower of this.standing) {
                if (tower.touches(x, z, runner.radius) || tower.touches(oldX, oldZ, runner.radius)) {
                    hitTower = tower;
                    break;
                }
            }
            let blocked = false;
            let contact: MovingMob | null = null;
            for (const enemy of this.enemies) {
                const e = enemy.node.position;
                if ((e.x - x) ** 2 + (e.z - z) ** 2 <= (runner.radius + enemy.radius) ** 2) {
                    if (enemy.opponent) {
                        blocked = true;
                        continue;
                    }
                    contact = enemy;
                    break;
                }
            }
            if (contact) {
                runner.opponent = contact;
                contact.opponent = runner;
                if (!runner.championAnimation) runner.nextHit = 0.28 + Math.random() * 0.22;
                runner.stride?.faceOpponent(contact.node);
                contact.stride?.faceOpponent(mob);
                if (runner.champion && !runner.stride) {
                    const other = contact.node.position;
                    mob.setRotationFromEuler(0, Math.atan2(x - other.x, z - other.z) * 180 / Math.PI, 0);
                }
                if (!runner.recovering || runner.nextHit <= 0) this.startChampionAttack(runner);
                else this.playChampionClip(runner, 'Idle');
                continue;
            } else if (blocked) {
                mob.setPosition(oldX, mob.position.y, oldZ);
                continue;
            } else if (hitTower) {
                if (hitTower.takeHit(this.towerDamage * (runner.champion ? 12 : 1))) this.standing.delete(hitTower);
                this.clashSparks(mob);
            } else {
                this.crossGates(runner, oldX, oldZ, from, to);
                if (this.portalEntry && this.portalExit) {
                    const entry = this.portalEntry.worldPosition;
                    const p = mob.position;
                    if ((p.x - entry.x) ** 2 + (p.z - entry.z) ** 2 < 0.42) {
                        const exit = this.portalExit.worldPosition;
                        mob.setPosition(exit.x + p.x - entry.x, 0.35, exit.z - 0.35);
                        runner.stride?.flash();
                    }
                }
                continue;
            }
            this.players.delete(runner);
            this.impact(mob);
            if (!this.standing.size) {
                this.finishMatch(true);
                return;
            }
        }
    }

    private fight(runner: Runner, enemy: MovingMob, dt: number) {
        runner.nextHit -= dt;
        if (runner.nextHit > 0) return;
        if (runner.championAnimation) {
            if (runner.recovering) {
                this.startChampionAttack(runner);
                return;
            }
            runner.recovering = true;
            runner.nextHit = Math.max(0, this.championAttackCooldown);
            this.playChampionClip(runner, 'Idle');
        } else runner.nextHit += 0.29 + Math.random() * 0.18;
        runner.health--;
        enemy.health--;
        this.clashSparks(runner.node, enemy.node, runner.health <= 0 || enemy.health <= 0);
        if (runner.health > 0 && enemy.health > 0) return;
        runner.opponent = enemy.opponent = null;
        if (enemy.health <= 0) {
            this.enemies.delete(enemy);
            this.impact(enemy.node);
        } else enemy.stride?.resumeTravel();
        if (runner.health <= 0) {
            this.players.delete(runner);
            this.impact(runner.node);
        } else {
            runner.stride?.resumeTravel();
            this.playChampionClip(runner, 'Run');
        }
    }

    private startChampionAttack(runner: Runner) {
        const state = this.playChampionClip(runner, 'Attack');
        if (!state) return;
        runner.recovering = false;
        runner.nextHit = state.duration / state.speed;
    }

    private playChampionClip(runner: Runner, suffix: string) {
        const animation = runner.championAnimation;
        const clip = animation?.clips.find(c => c.name.endsWith(suffix));
        if (!animation || !clip) return;
        const state = animation.getState(clip.name);
        if (suffix === 'Attack') {
            state.wrapMode = AnimationClip.WrapMode.Normal;
            state.speed = Math.max(0.1, this.championAttackSpeed);
            animation.play(clip.name);
        } else {
            state.wrapMode = AnimationClip.WrapMode.Loop;
            animation.crossFade(clip.name, 0.08);
        }
        return state;
    }

    private finishMatch(won: boolean) {
        this.enabled = false;
        if (won && this.nextMap && this.currentMap) {
            const previous = this.currentMap;
            const next = this.nextMap;
            this.nextMap = null;
            for (const group of this.clearGroups) group.active = false;
            next.active = true;
            const distance = next.worldPosition.z - previous.worldPosition.z;
            const mount = this.aimRoot ?? this.node;
            const drive = (node: Node) => {
                const end = node.position.clone();
                end.z += distance;
                return tween(node).to(2.8, { position: end }, { easing: 'sineInOut' });
            };
            if (this.worldCamera) drive(this.worldCamera.node).start();
            drive(mount).call(() => {
                previous.active = false;
                this.currentMap = next;
                this.lanes = this.nextLanes;
                this.dividers = this.nextDividers;
                this.splitter = this.nextSplitter;
                this.portalEntry = this.nextEntry;
                this.portalExit = this.nextExit;
                this.wavesStarted = false;
                this.bindLanes();
                this.enabled = true;
            }).start();
            return;
        }
        if (!won && this.defeatSound) this.playSound('defeat', [this.defeatSound], 0.7);
        if (!this.resultPanel) return;
        const title = this.resultPanel.getComponent(Label) ?? this.resultPanel.getComponentInChildren(Label);
        if (title) title.string = won ? 'HOÀN THÀNH' : 'THẤT BẠI';
        this.resultPanel.active = true;
    }

    private spreadSpeed(mob: MovingMob, speed: number) {
        return Math.max(-1, Math.min(1, mob.sideStep)) * speed * 1.35;
    }

    private nearestBase(x: number) {
        let nearest: EnemyBase | null = null;
        for (const base of this.standing) {
            if (!nearest || Math.abs(base.node.worldPosition.x - x) < Math.abs(nearest.node.worldPosition.x - x)) nearest = base;
        }
        return nearest;
    }

    private readonly clearanceProbe = new Vec3();

    private isClear(p: Readonly<Vec3>, radius: number) {
        if (!this.clearOfWalls(p, radius)) return false;
        const probe = this.clearanceProbe.set(p);
        this.deflectSplitter(probe, radius);
        for (const block of this.blocks) {
            if (block.enabledInHierarchy) block.deflect(probe, radius);
        }
        return Math.abs(p.x - probe.x) + Math.abs(p.z - probe.z) < 0.00001;
    }

    private pushFormation(block: PushBlock, apply: boolean) {
        for (const group of [this.players, this.enemies]) {
            for (const mob of group) {
                const p = mob.node.position;
                const next = this.nextPosition.set(p);
                block.deflect(next, mob.radius);
                if (next.x === p.x && next.z === p.z) continue;
                if (!this.isClear(next, mob.radius)) return false;
                if (apply) mob.node.setPosition(next);
            }
        }
        return true;
    }

    private clearOfWalls(p: Readonly<Vec3>, radius: number) {
        if (Math.abs(p.x) > 4 - radius) return false;
        for (const divider of this.dividers) {
            const c = divider.worldPosition, size = divider.worldScale;
            if (Math.abs(p.x - c.x) < size.x / 2 + radius - 0.00001 &&
                Math.abs(p.z - c.z) < size.z / 2 + radius - 0.00001) return false;
        }
        return true;
    }

    private deflectSplitter(p: Vec3, radius: number) {
        if (!this.splitter) return;
        const origin = this.splitter.worldPosition;
        for (const side of [-1, 1]) {
            const dx = side * 1.70, dz = -1.20;
            const x = p.x - origin.x, z = p.z - origin.z - 0.32;
            const t = Math.max(0, Math.min(1, (x * dx + z * dz) / (dx * dx + dz * dz)));
            const nx = x - t * dx, nz = z - t * dz;
            const distance = Math.hypot(nx, nz);
            const clearance = radius + 0.21;
            if (distance < clearance && distance > 0.000001) {
                p.x += nx * (clearance / distance - 1);
                p.z += nz * (clearance / distance - 1);
            }
        }
    }

    private walk(mob: MovingMob, lateral: number, z: number, dt: number) {
        this.nextPosition.set(mob.steer(lateral, dt), 0, z);
        this.deflectSplitter(this.nextPosition, mob.radius);
        for (const divider of this.dividers) this.skirt(divider, mob, dt);
        for (const block of this.blocks) {
            if (!block.enabledInHierarchy) continue;
            if (block.hingeRadius) block.deflectAtHinge(this.nextPosition, mob.radius);
            else this.skirt(block.node, mob, dt);
        }
        this.nextPosition.x = Math.max(-4 + mob.radius, Math.min(4 - mob.radius, this.nextPosition.x));
        if (!this.isClear(this.nextPosition, mob.radius)) this.nextPosition.set(mob.node.position);
        return this.nextPosition;
    }

    private skirt(obstacle: Node, mob: MovingMob, dt: number) {
        const next = this.nextPosition;
        const center = obstacle.worldPosition;
        const halfDepth = obstacle.worldScale.z / 2 + mob.radius;
        const gap = Math.abs(next.z - center.z) - halfDepth;
        if (gap > 0.9) return;
        const dx = next.x - center.x;
        const overlap = obstacle.worldScale.x / 2 + mob.radius - Math.abs(dx);
        if (overlap <= 0) return;
        const side = dx === 0 ? Math.sign(mob.laneBias) || 1 : Math.sign(dx);
        const oldZ = mob.node.position.z - center.z;
        if (gap < 0 && Math.abs(oldZ) < halfDepth - 0.0001) {
            // A sliding block can carry a runner already alongside its face.
            next.x += side * overlap;
        } else {
            const stride = (1 - Math.max(0, gap) / 0.9) * 3.6 * dt;
            next.x += side * Math.min(overlap, stride);
            // Once this step clears the corner, keep its forward travel.
            if (gap < 0 && overlap > stride) next.z = center.z + Math.sign(oldZ) * halfDepth;
        }
    }

    private crossGates(runner: Runner, oldX: number, oldZ: number, from: number, to: number) {
        const p = runner.node.position;
        for (const lane of this.lanes) {
            const gate = lane.gate;
            if (!gate?.activeInHierarchy || runner.crossed.has(gate)) continue;
            const start = lane.lastGate;
            const end = gate.worldPosition;
            const travelZ = end.z - start.z;
            const before = oldZ - (start.z + travelZ * from);
            const after = p.z - (start.z + travelZ * to);
            if (before < 0 || after > 0 || before === after) continue;
            const fraction = before / (before - after);
            const centerX = start.x + (end.x - start.x) * (from + fraction * (to - from));
            const halfWidth = 1.12 * Math.abs(gate.worldScale.x);
            if (Math.abs(oldX + (p.x - oldX) * fraction - centerX) > halfWidth) continue;

            runner.crossed.add(gate);
            this.playSound('gate', this.gateSounds, 0.28, 0.08);
            lane.gateSettings?.pulse();
            lane.pulse?.play('GateMultiply');
            if (runner.champion) continue;
            runner.node.getComponent(MobStride)?.flash();
            const total = lane.gateSettings?.multiplier ?? lane.multiplier;
            for (let i = 1; i < total; i++) {
                const offset = Math.ceil(i / 2) * 0.30 * (i % 2 ? 1 : -1);
                const position = new Vec3(Math.max(centerX - halfWidth, Math.min(centerX + halfWidth, p.x + offset)), p.y, p.z);
                const copy = instantiate(this.mobPrefab!);
                copy.setParent(runner.node.parent);
                // Spawn beside the parent only when the whole lateral path is clear.
                const probe = this.nextPosition;
                for (let step = 1; step <= 12; step++) {
                    probe.set(p.x + (position.x - p.x) * step / 12, p.y, p.z);
                    if (!this.isClear(probe, runner.radius)) {
                        position.set(p);
                        break;
                    }
                }
                copy.setPosition(position);
                copy.getComponent(MobStride)?.flash(p.x - position.x);
                this.players.add(new Runner(copy, new Set(runner.crossed)));
            }
        }
    }

    private createEffectMeshes() {
        this.smokeMesh = utils.createMesh(primitives.sphere(0.5, { segments: 8 }));
        this.smokeMaterial = new Material();
        this.smokeMaterial.initialize({ effectName: 'builtin-unlit', technique: 1 });
        this.smokeMaterial.setProperty('mainColor', new Color(221, 230, 239, 215));
        const positions = [0, 0, 0];
        const indices: number[] = [];
        for (let i = 0; i < 16; i++) {
            const angle = i * Math.PI / 8;
            const r = i % 2 ? 0.38 : 1 - (i % 4) * 0.085;
            positions.push(Math.cos(angle) * r, Math.sin(angle) * r, 0);
            indices.push(0, i + 1, (i + 1) % 16 + 1);
        }
        this.starMesh = utils.createMesh({ positions, indices });
        this.sparkMesh = utils.createMesh(primitives.sphere(0.5, { segments: 6 }));
        for (const tint of [new Color(255, 253, 255), new Color(255, 67, 121), new Color(203, 23, 58), new Color(163, 17, 48)]) {
            const material = new Material();
            material.initialize({ effectName: this.clashColors.length < 2 ? 'builtin-unlit' : 'builtin-standard', defines: { USE_INSTANCING: true } });
            material.setProperty('mainColor', tint);
            this.clashColors.push(material);
        }
    }

    private clashSparks(a: Node, b?: Node, defeated = false) {
        const x = b ? (a.position.x + b.position.x) / 2 : a.position.x;
        const z = b ? (a.position.z + b.position.z) / 2 : a.position.z;
        const tilt = Math.random() * 40;
        for (let i = 0; i < 2; i++) {
            const material = this.clashColors[1 - i];
            const star = this.takeEffect(a.parent!, this.starMesh!, material);
            star.setRotationFromEuler(-56, 0, tilt);
            star.setPosition(x, 0.56 + 0.012 * i, z + 0.012 * i);
            star.setScale(0.03, 0.03, 0.03);
            const radius = (i ? 0.36 : 0.48) * (b && !defeated ? 0.5 : 1);
            tween(star).to(0.055, { scale: new Vec3(radius, radius, radius) })
                .to(0.13, { scale: new Vec3(0.01, 0.01, 0.01) })
                .call(() => this.recycleEffect(star, material)).start();
        }
        if (!defeated) return;
        const count = 7;
        for (let i = 0; i < count && this.droplets.size < 96; i++) {
            const angle = (i + Math.random() * 0.5) * 2 * Math.PI / count + tilt;
            const reach = 0.48 + Math.random() * 0.50;
            const dx = Math.cos(angle) * reach, dz = Math.sin(angle) * reach;
            const material = this.clashColors[2 + i % 2];
            const bead = this.takeEffect(a.parent!, this.sparkMesh!, material);
            this.droplets.add(bead);
            bead.name = 'ImpactDroplet';
            const size = 0.09 + Math.random() * 0.11;
            bead.setPosition(x, 0.32, z);
            bead.setScale(size, size, size);
            tween(bead).to(0.14, { position: new Vec3(x + dx * 0.52, 0.58 + size, z + dz * 0.52) },
                { easing: 'quadOut' }).to(0.18, { position: new Vec3(x + dx, 0.07, z + dz) },
                { easing: 'quadIn' }).to(0.13, { scale: new Vec3(0, 0, 0) }).call(() => {
                    this.droplets.delete(bead);
                    this.recycleEffect(bead, material);
                }).start();
        }
    }

    private clashPart(parent: Node, mesh: Mesh, material: Material) {
        const node = new Node('ClashSpark');
        node.setParent(parent);
        const renderer = node.addComponent(MeshRenderer);
        renderer.mesh = mesh;
        renderer.setSharedMaterial(material, 0);
        return node;
    }

    private takeEffect(parent: Node, mesh: Mesh, material: Material) {
        let free = this.freeEffects.get(material);
        if (!free) {
            free = [];
            this.freeEffects.set(material, free);
        }
        const reused = free.pop();
        if (reused) {
            if (reused.parent !== parent) reused.setParent(parent);
            reused.active = true;
            return reused;
        }
        const node = this.clashPart(parent, mesh, material);
        this.effectNodes.add(node);
        return node;
    }

    private recycleEffect(node: Node, material: Material) {
        node.active = false;
        this.freeEffects.get(material)!.push(node);
    }

    onDestroy() {
        director.off(Director.EVENT_AFTER_DRAW, this.finishWarmup, this);
        this.shaderWarmup?.destroy();
        this.muzzleBlast?.destroy();
        this.readyChampion?.node.destroy();
        this.thrusters?.destroy();
        for (const armor of this.armorVariants.values()) armor.destroy();
        for (const node of this.effectNodes) {
            Tween.stopAllByTarget(node);
            node.destroy();
        }
        this.smokeMesh?.destroy();
        this.smokeMaterial?.destroy();
        this.goldHalo?.destroy();
        this.haloMesh?.destroy();
        this.rageGauge?.destroy();
        this.rageBox?.destroy();
        this.gaugeBolt?.destroy();
        for (const material of this.rageMaterials) material.destroy();
        this.sparkMesh?.destroy();
        this.starMesh?.destroy();
        for (const material of this.clashColors) material.destroy();
    }

    private impact(mob: Node) {
        if (this.enabled) this.playSound('impact', this.impactSounds, 0.28, 0.09);
        const visual = mob.getComponent(MobStride);
        if (visual) visual.burst();
        else {
            this.clashSparks(mob);
            const animation = mob.getComponent(SkeletalAnimation) ?? mob.getComponentInChildren(SkeletalAnimation);
            const deathClip = animation?.clips.find(clip => /death/i.test(clip.name));
            const death = deathClip && animation?.getState(deathClip.name);
            if (!death) {
                mob.destroy();
                return;
            }
            death.wrapMode = AnimationClip.WrapMode.Normal;
            animation!.play(death.name);
            const size = mob.scale.clone();
            tween(mob).delay(death.duration).to(0.16, { scale: size.multiplyScalar(0.05) })
                .call(() => mob.destroy()).start();
        }
    }
}
