import { _decorator, CCInteger, Component, MeshRenderer, Texture2D, Vec4 } from 'cc';
const { ccclass, property } = _decorator;

// Five-pixel-wide glyphs for health values beyond the model's authored 0–8 tiles.
const digits = [
    [14,17,19,21,25,17,14], [4,12,4,4,4,4,14], [14,17,1,2,4,8,31],
    [30,1,1,14,1,1,30], [2,6,10,18,31,2,2], [31,16,16,30,1,1,30],
    [14,16,16,30,17,17,14], [31,1,2,4,8,8,8], [14,17,17,14,17,17,14],
    [14,17,17,15,1,1,14],
];
const thousandsGlyph = [17,18,20,24,20,18,17];
const commaGlyph = [0,0,0,0,0,4,8];

@ccclass('EnemyBase')
export class EnemyBase extends Component {
   @property(MeshRenderer) healthDisplay: MeshRenderer | null = null;
   @property({ type: CCInteger, min: 1, tooltip: 'Starting hit points for this tower.' })
   startingHealth = 8;

   private hp = 0;
   get remainingHealth() { return this.hp; }
   private numberTexture: Texture2D | null = null;
   private originalAtlas: Texture2D | null = null;
   @property({ type: CCInteger, min: 1, displayName: 'Mobs Per Spawn' })
   waveSize = 4;

   @property({ min: 0.1, displayName: 'Spawn Interval (seconds)' })
   waveInterval = 4;

   private emitMob: ((offsetX: number, leadsWave: boolean) => void) | null = null;
   private untilSpawn = 0;
   private waveIndex = 0;
   private healthDirty = false;
   private body: MeshRenderer | null = null;

   startWaves(emit: (offsetX: number, leadsWave: boolean) => void) {
       this.emitMob = emit;
       this.waveIndex = 0;
       this.untilSpawn = 2 + Math.random() * 0.65;
   }

   update(dt: number) {
       if (!this.emitMob || this.hp <= 0) return;
       this.untilSpawn -= Math.min(dt, 0.25);
       const count = Math.max(1, Math.floor(this.waveSize));
       const interval = Math.max(0.1, this.waveInterval);
       const spacing = Math.min(0.13, interval / count);
       while (this.untilSpawn <= 0) {
           const side = this.waveIndex % 2 ? 1 : -1;
           this.emitMob(side * (0.10 + Math.random() * 0.14), this.waveIndex === 0);
           this.waveIndex = (this.waveIndex + 1) % count;
           this.untilSpawn += this.waveIndex ? spacing : interval - spacing * (count - 1);
       }
   }

   lateUpdate() {
       if (this.healthDirty) {
           this.updateHealthDisplay();
           this.healthDirty = false;
       }
   }

   touches(x: number, z: number, radius: number) {
       const bounds = this.body?.model?.worldBounds;
       const center = bounds?.center ?? this.node.worldPosition;
       const size = bounds?.halfExtents;
       const dx = Math.max(0, Math.abs(x - center.x) - (size?.x ?? 0.93));
       const dz = Math.max(0, Math.abs(z - center.z) - (size?.z ?? 1.01));
       return dx * dx + dz * dz <= radius * radius;
   }

   stopWaves() {
       this.emitMob = null;
   }

   onLoad() {
       this.body = this.getComponentsInChildren(MeshRenderer).find(r => r !== this.healthDisplay && r.enabledInHierarchy) ?? null;
       this.hp = Math.max(1, Math.floor(this.startingHealth));
       this.updateHealthDisplay();
   }

   private updateHealthDisplay() {
       const material = this.healthDisplay?.getMaterialInstance(0);
       if (!material) return;
       if (this.hp <= 8) {
           if (this.numberTexture) material.setProperty('mainTexture', this.originalAtlas);
           material.setProperty('tilingOffset', new Vec4(1, 1, this.hp / 16, 0));
           return;
       }

       const value = this.hp >= 1000 ? (this.hp / 1000).toFixed(1).replace('.', ',') + 'K' : String(this.hp);
       const width = Math.max(17, value.length * 6 + 3);
       const height = 11;
       const left = Math.floor((width - (value.length * 6 - 1)) / 2);
       const pixels = new Uint8Array(width * height * 4);
       for (let y = 0; y < height; y++) {
           for (let x = 0; x < width; x++) {
               const column = x - left;
               const char = value[Math.floor(column / 6)];
               const glyph = char === 'K' ? thousandsGlyph : char === ',' ? commaGlyph : digits[Number(char)];
               const ink = column >= 0 && column % 6 < 5 && glyph && (glyph[y - 2] & (16 >> (column % 6)));
               const i = (y * width + x) * 4;
               pixels[i] = ink ? 255 : 36;
               pixels[i + 1] = ink ? 255 : 46;
               pixels[i + 2] = ink ? 255 : 70;
               pixels[i + 3] = 255;
           }
       }
       if (!this.numberTexture) {
           this.originalAtlas = material.getProperty('mainTexture') as Texture2D;
           this.numberTexture = new Texture2D();
       }
       if (this.numberTexture.width !== width || this.numberTexture.height !== height) {
           this.numberTexture.reset({ width, height, format: Texture2D.PixelFormat.RGBA8888 });
       }
       this.numberTexture.uploadData(pixels);
       material.setProperty('mainTexture', this.numberTexture);
       material.setProperty('tilingOffset', new Vec4(16, 1, 0, 0));
   }

   onDestroy() {
       this.numberTexture?.destroy();
   }

   takeHit(damage = 1) {
       if (this.hp <= 0) return false;
       this.hp = Math.max(0, this.hp - damage);
       this.healthDirty = true;
       if (this.hp > 0) return false;
       this.stopWaves();
       this.node.destroy();
       return true;
   }
}
