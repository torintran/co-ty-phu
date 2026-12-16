# Third-party 3D assets

Every file in `public/models/` comes from a source whose licence allows use, modification and
redistribution in this repository. Add a row here (and a line in `NOTICE`) for each new asset.

| File | Used for | Source | Authors | Licence | Changes made here |
|------|----------|--------|---------|---------|-------------------|
| `models/tokens/sports_car.glb` | Sports car token | [KhronosGroup glTF-Sample-Assets: ToyCar](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/ToyCar) | Guido Odendahl (model), Eric Chadwick (materials, scene) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | Removed the cloth and cameras, textures resized to 512 px WebP, mesh simplified and quantized |
| `models/tokens/robot.glb` | AI robot token | [three.js examples: RobotExpressive](https://github.com/mrdoob/three.js/tree/dev/examples/models/gltf/RobotExpressive) | Tomás Laulhé / Quaternius (model), Don McCurdy (glTF conversion, expressions) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | Unused data pruned |
| `models/tokens/pup.glb` | Pet token | [KhronosGroup glTF-Sample-Assets: Fox](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/Fox) | PixelMannen (model, CC0); tomkranis (rigging and animation); @AsoboStudio and @scurest (glTF conversion) | Model [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/); rig, animation and conversion [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | Texture resized to 512 px WebP |

The other five tokens (scooter, conical hat, dragon boat, bullet train, jet) and the pedestals are
built in code in `src/three/world/tokenModels.js` and need no credit.
