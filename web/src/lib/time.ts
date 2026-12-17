/** 当前时间（秒）。包一层，渲染期间不直接调 Date.now，保持组件纯函数。 */
export function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}
