import { hashBlur } from "three/addons/tsl/display/hashBlur.js";
import { convertToTexture, Fn, mix, nodeObject, uniform, uv } from "three/tsl";
import { Node } from "three/webgpu";

/** Tilt-shift style blur: the further a pixel is from the vertical centre, the more it is blurred. */
class CheapDOFNode extends Node {
  static get type() { return "CheapDOFNode"; }

  textureNode: any;
  start = uniform(0.2);
  end = uniform(0.5);
  repeats = uniform(25);
  amount = uniform(0.003);

  constructor(textureNode: any) {
    super("vec4");
    this.textureNode = textureNode;
  }

  setup() {
    return Fn(() => {
      const strength = uv().y.sub(0.5).abs().smoothstep(this.start, this.end);
      const blurred = hashBlur(this.textureNode, strength.mul(this.amount), {
        repeats: this.repeats,
        premultipliedAlpha: true,
      });
      return mix(this.textureNode, blurred, strength);
    })();
  }
}

export const cheapDOF = (node: any): any => nodeObject(new CheapDOFNode(convertToTexture(node)) as any);
