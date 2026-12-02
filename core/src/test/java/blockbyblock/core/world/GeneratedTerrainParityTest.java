package blockbyblock.core.world;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import blockbyblock.core.golden.GoldenCsv;
import java.io.IOException;
import java.util.LinkedHashMap;
import org.junit.jupiter.api.Test;

class GeneratedTerrainParityTest {
    @Test void seedAndBlockQueriesMatchJsBeyondChunkBorders() throws IOException {
        var rows = GoldenCsv.read(GoldenCsv.dir().resolve("terrain/blocks.csv"));
        assertTrue(rows.size() > 100);
        var worlds = new LinkedHashMap<String,VoxelWorld>();
        for (String[] row : rows.reversed()) {
            VoxelWorld world = worlds.computeIfAbsent(row[0],VoxelWorld::generated);
            assertEquals(Long.parseLong(row[1]),Integer.toUnsignedLong(GeneratedTerrain.seedHash(row[0])));
            double x = Double.parseDouble(row[2]), y = Double.parseDouble(row[3]), z = Double.parseDouble(row[4]);
            assertEquals(Integer.parseInt(row[6]),world.biomeAt((long)x,(long)z));
            assertEquals(row[5].equals("air") ? null : row[5],world.blockIdAt(x,y,z),String.join(",",row));
        }
        VoxelWorld world = VoxelWorld.generated("Templecraft");
        var hit = world.raycast(1_000_005.5,130,-999_999.5,0,-1,0,150);
        assertEquals("grass.block",world.blockIdAt(hit.x,hit.y,hit.z));
        assertTrue(world.isSupported(hit.x+.5,hit.y+1,hit.z+.5,.3));
        assertFalse(world.intersectsPlayer(hit.x+.5,hit.y+1,hit.z+.5,.3,1.8));
        assertTrue(world.setBlock(hit.x,hit.y,hit.z,false));
        assertNull(world.blockIdAt(hit.x,hit.y,hit.z));
        assertTrue(world.moveRaw(hit.x+.5,hit.y+2,hit.z+.5,0,-6,0,.3,1.8).grounded);
        var water=world.raycast(-3199.5,65,-3199.5,0,-1,0,10,true);
        assertEquals(62,water.y);
        assertEquals("water",world.blockIdAt(water.x,water.y,water.z));
        assertTrue(world.sample(new double[] {-3199.8,61,-3199.8},new double[] {-3199.2,62.8,-3199.2}).inWater);
    }
}
