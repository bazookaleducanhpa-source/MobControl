import { Material, MeshRenderer, Node, SkeletalAnimation, utils, Vec3 } from 'cc';

// Both nozzles on the imported Mech exhaust along their local -Z axis.
export class ChampionThrusters {
    private readonly material = new Material();
    private readonly mesh = this.buildFlame();

    constructor() {
        this.material.initialize({ effectName: 'builtin-unlit', defines: { USE_VERTEX_COLOR: true } });
        this.material.setProperty('colorScale', new Vec3(1.65, 1.45, 1.4));
    }

    attach(animation: SkeletalAnimation) {
        const jets: Node[] = [];
        for (const path of animation.querySockets()) {
            if (!/\/Thruster_[LR]$/.test(path)) continue;
            const socket = animation.createSocket(path);
            if (!socket) continue;
            const jet = new Node('ExhaustFlame');
            jet.setParent(socket);
            jet.setScale(.018, .018, .018);
            const renderer = jet.addComponent(MeshRenderer);
            renderer.mesh = this.mesh;
            renderer.setSharedMaterial(this.material, 0);
            renderer.shadowCastingMode = MeshRenderer.ShadowCastingMode.OFF;
            jets.push(jet);
        }
        return jets;
    }

    private buildFlame() {
        const positions: number[] = [], indices: number[] = [], colors: number[] = [];
        const sides = 10;
        const rings = [[.14, -.035], [.21, .12], [.19, .36], [.105, .67], [.004, 1]];
        // Back faces of the amber shell leave a narrow rim around the shorter white flame.
        for (const shell of [true, false]) {
            const first = positions.length / 3;
            for (let row = 0; row < rings.length; row++) {
                const [r, z] = rings[row];
                const radius = r * (shell ? 1 : .82);
                for (let i = 0; i < sides; i++) {
                    const angle = 2 * Math.PI * i / sides;
                    positions.push(radius * Math.cos(angle), radius * Math.sin(angle), -z * (shell ? 1 : .81));
                    if (shell) colors.push(1, .48 + .24 * (1 - z), .035, 1);
                    else colors.push(1, .98, .89 - .23 * z, 1);
                    if (!row) continue;
                    const a = first + (row - 1) * sides + i, b = first + (row - 1) * sides + (i + 1) % sides;
                    if (shell) indices.push(a, b, a + sides, b, b + sides, a + sides);
                    else indices.push(a, a + sides, b, b, a + sides, b + sides);
                }
            }
        }
        return utils.createMesh({ positions, colors, indices });
    }

    destroy() {
        this.mesh.destroy();
        this.material.destroy();
    }
}
