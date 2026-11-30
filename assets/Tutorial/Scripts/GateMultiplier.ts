import { _decorator, CCInteger, Component, MeshRenderer, Texture2D, Vec4 } from 'cc';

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

    onEnable() {
        this.updateSign();
    }

    private updateSign() {
        if (!this.numberAtlas) return;
        const sign = this.getComponentsInChildren(MeshRenderer).find(renderer => renderer.node.name === 'MultiplierSign');
        const material = sign?.getMaterialInstance(0);
        if (!material) return;
        const tile = this.multiplier - 1;
        material.setProperty('mainTexture', this.numberAtlas);
        material.setProperty('tilingOffset', new Vec4(0.1, 0.1, tile % 10 / 10, Math.floor(tile / 10) / 10));
    }
}
