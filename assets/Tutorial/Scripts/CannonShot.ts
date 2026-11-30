import { _decorator, Animation, AnimationClip, Component, instantiate, isValid, SkeletalAnimation, Node, Prefab, tween, Vec3, input, Input, EventTouch } from 'cc';
import { PushBlock } from './PushBlock';
import { GateMultiplier } from './GateMultiplier';
import { EnemyBase } from './EnemyBase';
import { MobStride } from './MobStride';

const { ccclass, property } = _decorator;
const shootClip = 'PVP Cannon - Single Shot - Shoot Mob';

@ccclass('TutorialLane')
class TutorialLane {
    @property(Node) gate: Node | null = null;
    @property(PushBlock) block: PushBlock | null = null;
    @property(EnemyBase) base: EnemyBase | null = null;
    @property({ visible: false }) multiplier = 2; // Fallback for scenes saved before GateMultiplier.
    gateSettings: GateMultiplier | null = null;
    pulse: Animation | null = null;
}

@ccclass('CannonShot')
export class CannonShot extends Component {
    @property(Node)
    aimRoot: Node | null = null;

    @property(Node)
    muzzle: Node | null = null;

    @property(Prefab)
    mobPrefab: Prefab | null = null;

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
    private readonly standing = new Set<EnemyBase>();
    private firingAnimation: SkeletalAnimation | null = null;
    private readonly wheels: Node[] = [];
    private wheelAngle = 0;
    private activeTouch: number | null = null;
    private touchStartX = 0;
    private cannonStartX = 0;
    private shotIndex = 0;
    private readonly laneOffsets = [0, -0.38, 0.38, -0.18, 0.18];

    onLoad() {
        this.firingAnimation = this.getComponent(SkeletalAnimation);
        // Runtime skinning combines the rolling joints with the authored recoil.
        if (this.firingAnimation) this.firingAnimation.useBakedAnimation = false;
        this.node.walk(child => {
            if (child.name.startsWith('Wheel') && child.name.endsWith('_Roll')) this.wheels.push(child);
        });
    }

    start() {
        if (!this.lanes.length) {
            const lane = new TutorialLane();
            lane.gate = this.gate;
            lane.block = this.pushBlock;
            lane.base = this.enemyBase;
            this.lanes.push(lane);
        }
        for (const lane of this.lanes) {
            lane.gateSettings = lane.gate?.getComponent(GateMultiplier) ?? null;
            lane.pulse = lane.gate?.getComponentInChildren(Animation) ?? null;
            const state = lane.pulse?.getState('GateMultiply');
            if (state) state.wrapMode = AnimationClip.WrapMode.Normal;
            if (lane.base && !this.standing.has(lane.base)) {
                this.standing.add(lane.base);
                if (this.mobPrefab) lane.base.deployGuards(this.mobPrefab);
            }
        }
    }
    
    onEnable() {
        input.on(Input.EventType.TOUCH_START, this.beginFire, this);
        input.on(Input.EventType.TOUCH_END, this.releaseTouch, this);
        input.on(Input.EventType.TOUCH_CANCEL, this.releaseTouch, this);
        input.on(Input.EventType.TOUCH_MOVE, this.aim, this);
    }

    onDisable() {
        input.off(Input.EventType.TOUCH_START, this.beginFire, this);
        input.off(Input.EventType.TOUCH_END, this.releaseTouch, this);
        input.off(Input.EventType.TOUCH_CANCEL, this.releaseTouch, this);
        input.off(Input.EventType.TOUCH_MOVE, this.aim, this);
        this.endFire();
    }

    aim(event: EventTouch) {
        if (this.activeTouch === null || event.getID() !== this.activeTouch) return;
        const mount = this.aimRoot ?? this.node;
        const { y, z } = mount.position;
        const dragX = (event.getLocation().x - this.touchStartX) * 0.02;
        const nextX = Math.max(-3, Math.min(3, this.cannonStartX + dragX));
        const distance = nextX - mount.position.x;
        // The model's wheel radius is 0.46 world units.
        this.wheelAngle = (this.wheelAngle + distance / 0.46 * 180 / Math.PI) % 360;
        mount.setPosition(nextX, y, z);
    }

    lateUpdate() {
        // Apply travel after the recoil clip has sampled this frame's skeleton.
        for (const wheel of this.wheels) wheel.setRotationFromEuler(this.wheelAngle, 0, 0);
    }

    beginFire(event: EventTouch) {
        if (this.activeTouch !== null) return;
        this.activeTouch = event.getID();
        this.touchStartX = event.getLocation().x;
        this.cannonStartX = (this.aimRoot ?? this.node).position.x;
        this.scheduleOnce(this.startBurst, 0.15);
    }

    private startBurst() {
        if (this.activeTouch === null) return;
        this.fireOnce();
        this.schedule(this.fireOnce, 0.3);
    }

    private releaseTouch(event: EventTouch) {
        if (event.getID() === this.activeTouch) this.endFire();
    }

    endFire() {
        this.activeTouch = null;
        this.unschedule(this.startBurst);
        this.unschedule(this.fireOnce);
        const recoil = this.firingAnimation?.getState(shootClip);
        if (recoil?.isPlaying) {
            this.firingAnimation!.stop();
            recoil.setTime(0);
            recoil.sample();
        }
    }
    fireOnce() {
        if (!this.muzzle || !this.mobPrefab || !this.node.scene) return;
        this.firingAnimation?.play(shootClip);

        const mob = instantiate(this.mobPrefab);
        mob.setParent(this.node.scene);
        mob.setWorldPosition(this.muzzle.worldPosition);
        const { x: muzzleX, z } = mob.position;
        const x = muzzleX + this.laneOffsets[this.shotIndex];
        this.shotIndex = (this.shotIndex + 1) % this.laneOffsets.length;
        const lane = this.lanes.reduce((best, next) =>
            Math.abs(x - (best.gate?.worldPosition.x ?? 0)) <= Math.abs(x - (next.gate?.worldPosition.x ?? 0)) ? best : next);
        const center = lane.gate?.worldPosition;
        const gateZ = center?.z ?? z - 3;
        const laneX = center?.x ?? x;
        const passes = !!center && Math.abs(x - laneX) <= 1.12;
        const landingX = this.lanes.length > 1 ? Math.max(laneX - 1, Math.min(laneX + 1, x)) : x;
        tween(mob)
            .to(0.25, { position: new Vec3(landingX, 0, z - 1) })
            .to(Math.max(0, (z - 1 - gateZ) / 4), { position: new Vec3(landingX, 0, gateZ) })
            .call(() => {
                if (passes && this.enabledInHierarchy) {
                    lane.pulse?.play('GateMultiply');
                    mob.getComponent(MobStride)?.flash();
                    const multiplier = lane.gateSettings?.multiplier ?? lane.multiplier;
                    for (let i = 1; i < multiplier; ++i) {
                        const copy = instantiate(this.mobPrefab!);
                        copy.setParent(mob.parent);
                        const offset = Math.ceil(i / 2) * 0.30 * (i % 2 ? 1 : -1);
                        copy.setPosition(Math.max(laneX - 1, Math.min(laneX + 1, landingX + offset)), 0, gateZ);
                        copy.getComponent(MobStride)?.flash();
                        this.runToBlock(copy, lane);
                    }
                }
                this.runToBlock(mob, lane);
            })
            .start();
    }

    private runToBlock(runner: Node, lane: TutorialLane) {
        const blockZ = lane.block?.node.worldPosition.z ?? -2.7;
        const endZ = blockZ + 0.5;
        tween(runner).to(Math.max(0, (runner.position.z - endZ) / 4), { position: new Vec3(runner.position.x, 0, endZ) })
            .call(() => this.reachBlock(runner, lane)).start();
    }

    private reachBlock(runner: Node, lane: TutorialLane) {
        const base = lane.base && this.standing.has(lane.base) ? lane.base : this.standing.values().next().value as EnemyBase | undefined;
        if (!this.enabledInHierarchy || !base || !isValid(base.node, true)) {
            runner.destroy();
            return;
        }
        if (lane.block?.receiveMob()) {
            this.impact(runner);
            return;
        }
        const { z } = runner.position;
        const guard = base.engageGuard(runner.worldPosition.x);
        if (guard) {
            const contact = guard.worldPosition.clone();
            contact.z += 0.45;
            tween(runner)
                .to(Math.max(0, (z - contact.z) / 4), { position: contact })
                .call(() => {
                    if (isValid(guard, true)) this.impact(guard);
                    this.impact(runner);
                }).start();
            return;
        }
        const baseX = base.node.worldPosition.x;
        const targetX = Math.max(baseX - 0.7, Math.min(baseX + 0.7, runner.position.x));
        const finishZ = base.node.worldPosition.z + 0.9;
        const seconds = (z - finishZ) / 4;

        tween(runner)
            .to(seconds, { position: new Vec3(targetX, 0, finishZ) })
            .call(() => {
                if (this.enabledInHierarchy && isValid(base.node, true) && base.takeHit()) {
                    this.standing.delete(base);
                    if (!this.standing.size) {
                        if(this.resultPanel) this.resultPanel.active = true;
                        this.enabled = false;
                    }
                }
                this.impact(runner);
            })
            .start();
    }

    private impact(mob: Node) {
        const visual = mob.getComponent(MobStride);
        if (visual) visual.burst();
        else mob.destroy();
    }
}
