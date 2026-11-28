The map will be made off of hexagonal tiles which will ressemble an island.
The rules for island generation are the following.
-  When the map gets created, an initial map temperature is rolled, which defined the biomes that will make up this map.
- The size of the map is defined by the number of topics this course has. This is an integer number which is provided for generation
- After the temperature is defined, a biome is rolled for the tiles, which defined the temperature delta from the overall world temperature.
- This should leave us with a map that has around the same tmepreature
- After this an elevation map is computed, this raises the tiles to create sort of 3D terrain.
- After map generation, based on temperatuer and biome, additional assets are loaded onto the map. Elevation and biome define things like vegetation, tile color and possible animals or critters
- After the map is generated, the levels or nodes are placed along the map. These are nodes which are sequentially joined in a big chain, oine after another. 
- After the nodes are placed on the map, roads will be overlayed on top. These will connect the seuqential levels or nodes and must respect the perspective view of the map as well as the tile dfinition.
- Ths completes the generation of the map, marking the starting point with a pointer and the end goal with a checkered flag. 
