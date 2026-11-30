import { _decorator, Component, instantiate, MeshRenderer, Node, Prefab, Vec4 } from 'cc';
import { MobStride } from './MobStride';
const { ccclass, property } = _decorator;

@ccclass('EnemyBase')
export class EnemyBase extends Component {
   @property(MeshRenderer) healthDisplay: MeshRenderer | null = null;
   private hp = 8;
   private guards: Node[] = [];

   start() {
       this.updateHealthDisplay();
   }

   private updateHealthDisplay() {
       this.healthDisplay?.getMaterialInstance(0)?.setProperty('tilingOffset', new Vec4(1, 1, this.hp / 16, 0));
   }

   deployGuards(prefab: Prefab) {
       for (const x of [-0.7, 0.7]) {
           const guard = instantiate(prefab);
           guard.name = 'EnemyGuard';
           guard.setParent(this.node);
           guard.setPosition(x, 0, 2.4);
           guard.setRotationFromEuler(0, 180, 0);
           guard.getComponent(MobStride)?.markDefender();
           this.guards.push(guard);
       }
   }

   engageGuard(laneX: number) {
       this.guards.sort((a, b) => Math.abs(a.worldPosition.x - laneX) - Math.abs(b.worldPosition.x - laneX));
       return this.guards.shift();
   }

   takeHit(){
    if (this.hp <= 0) return false;

    this.hp--;
    this.updateHealthDisplay();
    console.log(`EnemyBase: ${this.hp} HP left`);

    if(this.hp === 0) {
        console.log("EnemyBase destroyed");
        this.node.destroy();
        return true;
    }
    return false;
    
   }
}


