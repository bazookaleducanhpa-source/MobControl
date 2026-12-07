import { Camera, Color, Material, Mesh, MeshRenderer, Node, SphereLight, Texture2D, utils, Vec3 } from 'cc';

export class MuzzleBlast {
    private readonly root = new Node('MuzzleBlast');
    private readonly flashMaterial = new Material();
    private readonly emberMaterial = new Material();
    private readonly flashMesh: Mesh;
    private readonly emberMesh: Mesh;
    private readonly flash: Node;
    private readonly embers: { node: Node; angle: number; reach: number }[] = [];
    private elapsed = Infinity;
    private strength = 1;
    private light: SphereLight | null = null;

    constructor(muzzle: Node, private readonly camera: Camera, atlas: Texture2D, lightNearby = false) {
        this.root.setParent(muzzle.scene);
        if (lightNearby) {
            this.light = this.root.addComponent(SphereLight);
            this.light.color = new Color(255, 207, 126);
            this.light.range = 1.85;
            this.light.size = 0.18;
            this.light.enabled = false;
        }
        this.root.setWorldPosition(muzzle.worldPosition);
        this.root.setWorldRotation(camera.node.worldRotation);
        // Submit both materials on the first frame while the effect is subpixel.
        this.root.setScale(.0001, .0001, .0001);
        this.flashMaterial.initialize({ effectName: 'builtin-unlit', technique: 1,
            defines: { USE_TEXTURE: true, USE_VERTEX_COLOR: true } });
        this.flashMaterial.setProperty('mainTexture', atlas);
        this.flashMaterial.setProperty('colorScale', new Vec3(2.0, 1.55, 1.22));
        this.emberMaterial.initialize({ effectName: 'builtin-unlit', defines: { USE_VERTEX_COLOR: true } });
        this.emberMaterial.setProperty('colorScale', new Vec3(1.8, 1.35, 1.0));
        // Two sizes of the same flash tile make a hot core inside the orange fringe.
        const positions: number[] = [], uvs: number[] = [], colors: number[] = [], indices: number[] = [];
        for (const [size, depth, green, blue] of [[1.52, 0, .39, .035], [.85, .008, .93, .62]]) {
            const first = positions.length / 3;
            for (const [x, y] of [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]]) {
                positions.push(x * size, .14 + y * size, depth);
                uvs.push(.25 + x * .49, .25 - y * .49);
                colors.push(1, green, blue, 1);
            }
            indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
        }
        this.flashMesh = utils.createMesh({ positions, uvs, colors, indices });
        this.emberMesh = utils.createMesh({
            positions: [0, -.55, 0, .5, .10, 0, 0, .48, 0, -.5, .10, 0],
            colors: [1, .28, .015, 1, 1, .66, .10, 1, 1, .94, .58, 1, 1, .66, .10, 1],
            indices: [0, 1, 2, 0, 2, 3],
        });
        this.flash = this.part('MuzzleFlash', this.flashMesh, this.flashMaterial);
        for (let i = 0; i < 7; i++) {
            this.embers.push({ node: this.part('MuzzleEmber', this.emberMesh, this.emberMaterial), angle: 0, reach: 0 });
        }
    }

    private part(name: string, mesh: Mesh, material: Material) {
        const node = new Node(name);
        node.setParent(this.root);
        const renderer = node.addComponent(MeshRenderer);
        renderer.mesh = mesh;
        renderer.setSharedMaterial(material, 0);
        return node;
    }

    finishWarmup() {
        if (!Number.isFinite(this.elapsed)) this.root.active = false;
    }

    stop() {
        this.elapsed = Infinity;
        this.root.active = false;
    }

    emit(position: Readonly<Vec3>, champion: boolean) {
        this.elapsed = 0;
        this.strength = champion ? 1.65 : 1;
        this.root.setWorldPosition(position.x, position.y + .11, position.z);
        this.root.setWorldRotation(this.camera.node.worldRotation);
        this.root.setScale(this.strength, this.strength, this.strength);
        this.root.active = this.flash.active = true;
        this.flash.setPosition(0, champion ? -.17 : 0, champion ? .60 : .05);
        this.flash.setRotationFromEuler(0, 0, Math.random() * 65 - 32);
        const count = champion ? this.embers.length : 4;
        for (let i = 0; i < this.embers.length; i++) {
            const ember = this.embers[i];
            ember.node.active = i < count;
            if (!ember.node.active) continue;
            ember.angle = -1.62 + 3.24 * (i + .2 + Math.random() * .6) / count;
            ember.reach = .76 + Math.random() * .53;
            ember.node.setRotationFromEuler(0, 0, -ember.angle * 180 / Math.PI);
        }
        this.update(0);
    }

    update(dt: number) {
        if (!Number.isFinite(this.elapsed)) return;
        this.elapsed += dt;
        if (this.light) {
            const pulse = Math.max(0, 1 - this.elapsed / 0.095);
            this.light.enabled = pulse > 0;
            if (pulse > 0) this.light.luminance = 4800 * pulse * pulse * this.strength;
        }
        const t = this.elapsed / (.24 + .07 * (this.strength - 1));
        if (t >= 1) {
            this.stop();
            return;
        }
        const flare = 1 - Math.max(0, (t - .15) / .54);
        this.flash.active = flare > 0;
        if (this.flash.active) this.flash.setScale(flare, flare, 1);
        for (const { node, angle, reach } of this.embers) {
            if (!node.active) continue;
            const distance = (.24 + t * (2 - t)) * reach;
            node.setPosition(Math.sin(angle) * distance, Math.cos(angle) * distance - .13 * t * t, .02);
            node.setScale(.085 * (1 - t), (.21 + .14 * reach) * (1 - t * t), 1);
        }
    }

    destroy() {
        this.root.destroy();
        this.flashMesh.destroy();
        this.emberMesh.destroy();
        this.flashMaterial.destroy();
        this.emberMaterial.destroy();
    }
}
