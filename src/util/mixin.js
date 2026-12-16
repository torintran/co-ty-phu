/**
 * Copy the methods of one or more "mixin" classes onto a target class.
 *
 * Large classes (World, UI, GameState) are split by feature into files that each
 * export a plain class holding a group of methods. The owning class then calls
 * applyMixins(Target, MixinA, MixinB) so every method behaves exactly as if it
 * had been written inside Target (same `this`, getters kept).
 *
 * A name defined twice throws at load time, so two features can never silently
 * overwrite each other's method.
 */
export function applyMixins(target, ...mixins) {
  for (const mixin of mixins) {
    for (const key of Object.getOwnPropertyNames(mixin.prototype)) {
      if (key === 'constructor') continue;
      if (Object.prototype.hasOwnProperty.call(target.prototype, key)) {
        throw new Error(`[mixin] ${target.name}.${key} is defined twice (${mixin.name})`);
      }
      Object.defineProperty(target.prototype, key, Object.getOwnPropertyDescriptor(mixin.prototype, key));
    }
  }
  return target;
}
