import { _decorator, CCInteger, Component, Enum, Material, Mesh, Node, utils, MeshRenderer, Texture2D, Vec3, Vec4 } from 'cc';

import { EDITOR } from 'cc/env';

enum GateMovement { Stationary, Horizontal, Vertical }

const { ccclass, executeInEditMode, property } = _decorator;

@ccclass('GateMultiplier')
@executeInEditMode
export class GateMultiplier extends Component {
    @property({ type: Texture2D, visible: false })
    private numberAtlas: Texture2D | null = null;

    @property
    private _multiplier = 2;

    @property({ type: CCInteger, min: 1, max: 99, step: 1, tooltip: 'Total mobs leaving the gate for each mob entering.' })
    get multiplier() { return this._multiplier; }
    set multiplier(value: number) {
        this._multiplier = Number.isFinite(value) ? Math.max(1, Math.min(99, Math.round(value))) : 1;
        if (this.enabledInHierarchy) this.updateSign();
    }

    @property({ type: Enum(GateMovement), tooltip: 'Horizontal slides across the beach (X). Vertical travels along the beach (Z).' })
    movement = GateMovement.Stationary;

    @property({ min: 0, tooltip: 'Maximum distance from the starting position.' })
    travelDistance = 1;

    @property({ min: 0.1, tooltip: 'Seconds for one complete round trip.' })
    cycleSeconds = 4;

    private readonly origin = new Vec3();
    private elapsed = 0;
    private plate: Mesh | null = null;
    private frameMaterial: Material | null = null;
    private panel: Node | null = null;
    private pulseTime = 0;
    private panelTexture: Texture2D | null = null;

    start() {
        this.origin.set(this.node.position);
        if (!EDITOR) this.buildPanel();
    }

    private buildPanel() {
        for (const renderer of this.getComponentsInChildren(MeshRenderer)) renderer.enabled = false;
        this.plate = utils.createMesh({
            positions: [-1.26, -0.38, 0, 1.26, -0.38, 0, 1.26, 0.38, 0, -1.26, 0.38, 0],
            uvs: [0, 1, 1, 1, 1, 0, 0, 0], indices: [0, 1, 2, 0, 2, 3],
        });
        const panel = new Node('GateDisplay');
        this.panel = panel;
        panel.setParent(this.node);
        panel.setPosition(0, 0.42, 0);
        panel.setRotationFromEuler(-49, 0, 0);
        const renderer = panel.addComponent(MeshRenderer);
        renderer.mesh = this.plate;
        renderer.shadowCastingMode = MeshRenderer.ShadowCastingMode.OFF;
        this.frameMaterial = new Material();
        this.frameMaterial.initialize({ effectName: 'builtin-unlit', technique: this.numberAtlas ? 1 : 0, defines: { USE_TEXTURE: true } });
        renderer.setSharedMaterial(this.frameMaterial, 0);
        if (this.numberAtlas) {
            this.updateSign();
            return;
        }
        this.panelTexture = new Texture2D();
        this.panelTexture.reset({ width: 192, height: 64, format: Texture2D.PixelFormat.RGBA8888 });
        this.frameMaterial.setProperty('mainTexture', this.panelTexture);
        this.drawPanel();
    }

    private drawPanel() {
        if (!this.panelTexture) return;
        const pixels = new Uint8Array(192 * 64 * 4);
        const label = '×' + this.multiplier;
        const glyphs = ['1110111','0010010','1011101','1011011','0111010','1101011','1101111','1010010','1111111','1111011'];
        const ink = (x: number, y: number) => {
            const letter = Math.floor((x - (192 - label.length * 27) / 2) / 27);
            const u = (x - (192 - label.length * 27) / 2) - letter * 27;
            const v = y - 16;
            if (letter < 0 || letter >= label.length || u < 2 || u >= 23 || v < 0 || v >= 31) return false;
            if (letter === 0) return v > 7 && v < 25 && Math.min(Math.abs(u - v + 4), Math.abs(u + v - 29)) < 2.8;
            const flags = glyphs[Number(label[letter])];
            return (u > 4 && u < 20 && ((v < 5 && flags[0] === '1') || (Math.abs(v - 15) < 3 && flags[3] === '1') || (v > 25 && flags[6] === '1')))
                || ((u < 7 || u > 17) && v >= 4 && v < 27 && flags[(v < 15 ? 1 : 4) + (u > 17 ? 1 : 0)] === '1');
        };
        for (let y = 0; y < 64; y++) for (let x = 0; x < 192; x++) {
            const edge = Math.min(y, 63 - y, x - Math.abs(y - 31) * 0.22, 191 - x - Math.abs(y - 31) * 0.22);
            const sheen = 72 * Math.exp(-((y - 17 - x * 0.05) ** 2) / 32);
            const edgeGlow = 50 * Math.exp(-((edge - 8) ** 2) / 20);
            const bevel = y < 32 ? 14 : 0;
            let color = edge < 4 ? [11 + bevel, 26 + bevel, 61 + bevel]
                : edge < 8 ? [58 + bevel, 213 + bevel, 248]
                    : [12 + sheen * 0.8, 112 + y * 0.85 + sheen + edgeGlow, 194 + sheen * 0.65 + edgeGlow];
            if (ink(x - 2, y) || ink(x + 2, y) || ink(x, y - 2) || ink(x, y + 2)) color = [14, 29, 66];
            if (ink(x, y)) color = [249, 254, 255];
            pixels.set([...color.map(value => Math.min(255, value)), 255], (y * 192 + x) * 4);
        }
        this.panelTexture.uploadData(pixels);
    }

    pulse() {
        this.pulseTime = 0.18;
    }

    update(dt: number) {
        if (this.panel && this.pulseTime > 0) {
            this.pulseTime = Math.max(0, this.pulseTime - dt);
            const scale = 1 + Math.sin(this.pulseTime / 0.18 * Math.PI) * 0.09;
            this.panel.setScale(scale, scale, 1);
        }
        if (EDITOR || this.movement === GateMovement.Stationary) return;
        this.elapsed += dt;
        const offset = this.travelDistance * Math.sin(2 * Math.PI * this.elapsed / Math.max(0.1, this.cycleSeconds));
        const horizontal = this.movement === GateMovement.Horizontal;
        this.node.setPosition(this.origin.x + (horizontal ? offset : 0), this.origin.y,
            this.origin.z + (horizontal ? 0 : offset));
    }

    onEnable() {
        this.updateSign();
    }

    onDestroy() {
        this.plate?.destroy();
        this.frameMaterial?.destroy();
        this.panelTexture?.destroy();
    }

    private updateSign() {
        this.drawPanel();
        if (!this.numberAtlas) return;
        const material = EDITOR
            ? this.getComponentsInChildren(MeshRenderer).find(r => r.node.name === 'MultiplierSign')?.getMaterialInstance(0)
            : this.frameMaterial;
        if (!material) return;
        const tile = this.multiplier - 1;
        material.setProperty('mainTexture', this.numberAtlas);
        material.setProperty('tilingOffset', new Vec4(0.1, 0.1, tile % 10 / 10, Math.floor(tile / 10) / 10));
    }
}
