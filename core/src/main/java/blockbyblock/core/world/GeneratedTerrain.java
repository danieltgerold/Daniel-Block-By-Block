package blockbyblock.core.world;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.HashMap;
import java.util.Map;
import java.util.TreeMap;

/** The same seeded columns and ore anchors as src/generated-terrain.js. */
public final class GeneratedTerrain {
    public static final int TOP = 216;
    static final int MIN_SURFACE = 24;
    private static final int SIZE = 16;
    private static final int AREA = SIZE * SIZE;
    private static final int[][] STEPS = {{1,0,0},{-1,0,0},{0,1,0},{0,-1,0},{0,0,1},{0,0,-1}};
    private record Ore(String id, int min, int max, int attempts, int size) {}
    private static final Ore[] ORES = {
        new Ore("coal.ore",1,127,20,17), new Ore("iron.ore",1,63,20,9),
        new Ore("gold.ore",1,31,2,9), new Ore("redstone.ore",1,15,8,8),
        new Ore("diamond.ore",1,15,1,8), new Ore("lapis.ore",1,30,1,7),
        new Ore("emerald.ore",4,31,1,1)
    };
    private static final int SEA_LEVEL = BiomeTerrain.SEA_LEVEL;
    private static final int FEATURE_GRID = 6, FEATURE_REACH = 9;
    private static final int[][] STARTER_TREES = {{10,0},{0,10},{-10,0}};
    private static final int[][] CARDINALS = {{1,0},{-1,0},{0,1},{0,-1}};
    private static final int[][] VINE_SOURCES = {{0,0},{1,0},{-1,0},{0,1},{0,-1}};
    private static final String[] VINE_FACINGS = {"east","west","south","north"};
    private static final int JUNGLE = 9, DARK_OAK = 4;
    private static final String[] TREE_NAMES = {"oak","birch","dark.oak","pine","pine","acacia","jungle","jungle"};
    private static final int[] DENSITY = {5,73,55,65,86,54,64,16,0,86,8,3,1,1,48};
    private record Column(long x, long z) {}
    private static final class Chunk {
        final byte[] heights = new byte[AREA];
        final byte[] biomes = new byte[AREA], water = new byte[AREA];
        final boolean[] ice = new boolean[AREA], riverBanks = new boolean[AREA], turf = new boolean[AREA];
        final String[] materials = new String[AREA];
        Map<Integer,Map<Integer,String>> features;
        Map<Integer,String> vineFacings, groundPlants;
        final Map<Integer,Integer> cocoaAges = new HashMap<>();
        CaveGeneration.Data caves;
        short[] positions;
        byte[] kinds;
    }
    private static final class Sequence {
        int state;
        Sequence(int initial) { state = initial; }
        long next(long bound) {
            state = state * 1664525 + 1013904223;
            return (long) (Integer.toUnsignedLong(state) / 4294967296.0 * bound);
        }
    }
    private final int seed;
    private final LinkedHashMap<Column,Chunk> chunks = new LinkedHashMap<>(16, .75f, true);
    private final Column spawn;
    private final CaveGeneration caves;
    private final BiomeTerrain.Noise climate = this::noise;

    public GeneratedTerrain(String seed) {
        this.seed = seedHash(seed);
        this.spawn = findSpawn();
        this.caves=new CaveGeneration(this::raw,(x,z,salt)->new Sequence(hash(this.seed,x,z,salt))::next,spawn.x,spawn.z);
    }

    private BiomeTerrain.Site raw(long x,long z) { return BiomeTerrain.column(climate,x,z); }
    private Column findSpawn() {
        for (long r=0;r<=80;r++) for (long z=-r;z<=r;z++) for (long x=-r;x<=r;x++) {
            if (Math.max(Math.abs(x),Math.abs(z))!=r) continue;
            long px=x*SIZE,pz=z*SIZE;
            var at=raw(px,pz);
            if (!at.material().equals("grass.block") || at.surface()<64 || at.surface()>95) continue;
            boolean treesFit=true;
            for (int[] d : STARTER_TREES) if (raw(px+d[0],pz+d[1]).water()!=0) treesFit=false;
            if (treesFit) return new Column(px,pz);
        }
        return new Column(0,0);
    }

    public static int seedHash(String value) {
        int h = 0x811c9dc5;
        for (int i=0;i<value.length();i++) h = (h ^ value.charAt(i))*0x01000193;
        return h;
    }
    private static int hash(int seed,long x,long z,int salt) {
        int h = seed ^ (int)x*0x9e3779b1 ^ (int)z*0x85ebca77 ^ salt;
        h = (h ^ (h >>> 16))*0x7feb352d;
        h = (h ^ (h >>> 15))*0x846ca68b;
        return h ^ (h >>> 16);
    }
    private static double smooth(double t) { return t*t*(3-2*t); }
    private static double lerp(double a,double b,double t) { return a+(b-a)*t; }
    private double sample(long x,long z,int salt) { return Integer.toUnsignedLong(hash(seed,x,z,salt))/2147483648.0-1; }
    private double noise(double x,double z,int salt) {
        long ix = (long)Math.floor(x), iz = (long)Math.floor(z);
        double tx = smooth(x-ix), tz = smooth(z-iz);
        return lerp(lerp(sample(ix,iz,salt),sample(ix+1,iz,salt),tx),
            lerp(sample(ix,iz+1,salt),sample(ix+1,iz+1,salt),tx),tz);
    }
    public int heightAt(long x,long z) { return raw(x,z).surface(); }
    private static int coord(long x,long z) { return (int)((z&15)*SIZE+(x&15)); }
    private Chunk chunk(long cx,long cz) {
        Column key = new Column(cx,cz);
        Chunk existing = chunks.get(key);
        if (existing != null) return existing;
        Chunk c = new Chunk();
        for (int z=0;z<SIZE;z++) for (int x=0;x<SIZE;x++) {
            int i=z*SIZE+x;
            var at=raw(cx*SIZE+x,cz*SIZE+z);
            c.heights[i]=(byte)at.surface();
            c.biomes[i]=(byte)at.biome();
            c.ice[i]=at.ice();
            c.water[i]=(byte)(at.water()-(at.ice()?1:0));
            c.materials[i]=at.material();
            c.turf[i]=at.turf();
            c.riverBanks[i]=at.riverBank();
        }
        chunks.put(key,c);
        if (chunks.size() > 384) chunks.remove(chunks.keySet().iterator().next());
        return c;
    }

    private Chunk at(long x,long z) { return chunk(Math.floorDiv(x,SIZE),Math.floorDiv(z,SIZE)); }
    int surface(long x,long z) { return Byte.toUnsignedInt(at(x,z).heights[coord(x,z)]); }
    public int biomeAt(long x,long z) { return at(x,z).biomes[coord(x,z)]; }
    int waterTop(long x,long z) { return at(x,z).water[coord(x,z)]; }

    private CaveGeneration.Data carve(long cx,long cz,Chunk chunk) {
        if (chunk.caves==null) chunk.caves=caves.bake(cx,cz,chunk.heights,chunk.water);
        return chunk.caves;
    }
    boolean carved(long x,int y,long z) {
        if (y<=0 || y>=TOP) return false;
        long cx=Math.floorDiv(x,SIZE),cz=Math.floorDiv(z,SIZE);
        return carve(cx,cz,chunk(cx,cz)).carved(coord(x,z),y);
    }
    java.util.List<CaveGeneration.Span> localPools(long x,long z) {
        long cx=Math.floorDiv(x,SIZE),cz=Math.floorDiv(z,SIZE);
        return carve(cx,cz,chunk(cx,cz)).pools.getOrDefault(coord(x,z),java.util.List.of());
    }

    private static void putFeature(Chunk chunk,long x0,long z0,long x,int y,long z,String id) {
        if (x<x0 || x>=x0+SIZE || z<z0 || z>=z0+SIZE) return;
        int i=coord(x,z);
        if (y<=Byte.toUnsignedInt(chunk.heights[i]) || y<chunk.water[i]
            || chunk.ice[i] && y==SEA_LEVEL-1 && !id.equals("ice")) return;
        var column=chunk.features.computeIfAbsent(i,k->new HashMap<>());
        String old=column.get(y);
        if (old==null || id.endsWith(".log") && !old.endsWith(".log")) column.put(y,id);
    }

    private static boolean treeSoil(String material) {
        return material.equals("grass.block") || material.equals("dirt") || material.equals("podzol");
    }

    private boolean addTree(Chunk chunk,long x0,long z0,long x,int y,long z,int kind,int variant) {
        String cells=BiomeTrees.SHAPES[kind][variant], wood=TREE_NAMES[kind];
        String log=wood+".log", leaf=wood+".leaves", alphabet=BiomeTrees.ALPHABET;
        for (int i=0;i<cells.length();i+=4) {
            if (cells.charAt(i+3)!='L') continue;
            var site=raw(x+alphabet.indexOf(cells.charAt(i))-12,z+alphabet.indexOf(cells.charAt(i+2))-12);
            int offset=alphabet.indexOf(cells.charAt(i+1)), by=y+offset;
            if (by<=site.surface() || by<site.water()
                || offset==0 && (site.surface()!=by-1 || !treeSoil(site.material())
                    || carved(x+alphabet.indexOf(cells.charAt(i))-12,by-1,z+alphabet.indexOf(cells.charAt(i+2))-12))) return false;
        }
        for (int i=0;i<cells.length();i+=4) {
            putFeature(chunk,x0,z0,x+alphabet.indexOf(cells.charAt(i))-12,y+alphabet.indexOf(cells.charAt(i+1)),
                z+alphabet.indexOf(cells.charAt(i+2))-12,cells.charAt(i+3)=='L'?log:leaf);
        }
        return true;
    }

    private void fillFeatures(Chunk chunk,long cx,long cz) {
        chunk.features=new HashMap<>();
        long x0=cx*SIZE,z0=cz*SIZE;
        for (int[] d : STARTER_TREES) {
            long x=spawn.x+d[0],z=spawn.z+d[1];
            if (x<x0-FEATURE_REACH || x>=x0+SIZE+FEATURE_REACH || z<z0-FEATURE_REACH || z>=z0+SIZE+FEATURE_REACH) continue;
            var site=raw(x,z);
            if (site.water()==0 && !addTree(chunk,x0,z0,x,site.surface()+1,z,0,Integer.remainderUnsigned(hash(seed,x,z,0x48c144e5),3))) {
                addTree(chunk,x0,z0,x,site.surface()+1,z,0,0);
            }
        }
        for (long az=Math.floorDiv(z0-FEATURE_REACH,FEATURE_GRID);az<=Math.floorDiv(z0+SIZE-1+FEATURE_REACH,FEATURE_GRID);az++) {
            for (long ax=Math.floorDiv(x0-FEATURE_REACH,FEATURE_GRID);ax<=Math.floorDiv(x0+SIZE-1+FEATURE_REACH,FEATURE_GRID);ax++) {
                Sequence random=new Sequence(hash(seed,ax,az,0x3edb1181));
                long x=ax*FEATURE_GRID+random.next(FEATURE_GRID),z=az*FEATURE_GRID+random.next(FEATURE_GRID);
                long roll=random.next(100),variant=random.next(4),style=random.next(100);
                var at=raw(x,z);
                int biome=at.biome(),y=at.surface()+1;
                if (at.water()!=0 || Math.max(Math.abs(x-spawn.x),Math.abs(z-spawn.z))<=5) continue;
                if (biome==15 && roll<42) {
                    int height=3+(int)random.next(5)+(style<29?6:0);
                    for (int dy=0;dy<height;dy++) {
                        int radius=dy>=height-3?0:height>8 && dy<height/3.0?2:1;
                        for (int dz=-radius;dz<=radius;dz++) for (int dx=-radius;dx<=radius;dx++) {
                            if (Math.abs(dx)+Math.abs(dz)<=radius+(radius==1 && dy==0?1:0))
                                putFeature(chunk,x0,z0,x+dx,y+dy,z+dz,"packed.ice");
                        }
                    }
                    continue;
                }
                if (biome==8 && roll<8) {
                    for (int dy=0;dy<1+variant;dy++) putFeature(chunk,x0,z0,x,y+dy,z,"cactus");
                    continue;
                }
                String material=at.material();
                if (biome==JUNGLE && roll>=DENSITY[JUNGLE] && treeSoil(material) && !carved(x,y-1,z)) {
                    putFeature(chunk,x0,z0,x,y,z,"jungle.log");
                    for (int dy=0;dy<=1;dy++) {
                        int radius=2-dy;
                        for (int dz=-radius;dz<=radius;dz++) for (int dx=-radius;dx<=radius;dx++) {
                            if (Math.abs(dx)+Math.abs(dz)<=radius+1)
                                putFeature(chunk,x0,z0,x+dx,y+dy,z+dz,"oak.leaves");
                        }
                    }
                    putFeature(chunk,x0,z0,x,y+2,z,"oak.leaves");
                    continue;
                }
                if (biome>=DENSITY.length || roll>=DENSITY[biome]
                    || !treeSoil(material)) continue;
                int kind=biome==2 || biome==3 && style<50 ? 1 : biome==4 ? 2 : biome==6 && style<33 ? 4
                    : biome==5 || biome==6 || biome==14 ? 3 : biome==7 ? 5 : biome==9 ? style<20?7:6 : 0;
                if (addTree(chunk,x0,z0,x,y,z,kind,(int)variant)
                    && biome==9 && style%3==0 && x-1>=x0 && x-1<x0+SIZE && z>=z0 && z<z0+SIZE) {
                    putFeature(chunk,x0,z0,x-1,y+1,z,"cocoa.pod");
                    chunk.cocoaAges.put((y+1)*AREA+coord(x-1,z),(int)variant%3);
                }
            }
        }
        for (int i=0;i<AREA;i++) if (chunk.ice[i]) {
            putFeature(chunk,x0,z0,x0+(i&15),SEA_LEVEL-1,z0+(i>>>4),"ice");
        }
        addCane(chunk,cx,cz,x0,z0);
        for (int i=0;i<AREA;i++) {
            int biome=chunk.biomes[i],ground=Byte.toUnsignedInt(chunk.heights[i]);
            if (biome<12 || biome>15 || chunk.water[i]>ground+1 || chunk.ice[i]) continue;
            long x=x0+(i&15),z=z0+(i>>>4);
            Map<Integer,String> column=chunk.features.get(i);
            if ((treeSoil(chunk.materials[i]) || chunk.materials[i].equals("snow.block")) && !carved(x,ground,z))
                putFeature(chunk,x0,z0,x,ground+1,z,"snow");
            if (column==null) continue;
            int top=-1;
            String topBlock=null;
            for (var cell : column.entrySet()) if (cell.getKey()>top && !cell.getValue().equals("snow")) {
                top=cell.getKey();
                topBlock=cell.getValue();
            }
            if (topBlock!=null && topBlock.endsWith(".leaves")) putFeature(chunk,x0,z0,x,top+1,z,"snow");
        }
    }

    private void addCane(Chunk chunk,long cx,long cz,long x0,long z0) {
        for (long pz=cz-1;pz<=cz+1;pz++) for (long px=cx-1;px<=cx+1;px++) {
            Sequence random=new Sequence(hash(seed,px,pz,0x34d53a0b));
            long ax=px*SIZE+random.next(SIZE),az=pz*SIZE+random.next(SIZE),chance=random.next(6);
            if (chance!=0 && (chance!=1 || raw(ax,az).biome()!=8)) continue;
            if (ax<x0-4 || ax>=x0+SIZE+4 || az<z0-4 || az>=z0+SIZE+4) continue;
            for (int attempt=0;attempt<20;attempt++) {
                long x=ax+random.next(9)-4,z=az+random.next(9)-4,roll=random.next(18);
                int height=roll<11?2:roll<16?3:4;
                if (x<x0 || x>=x0+SIZE || z<z0 || z>=z0+SIZE) continue;
                int i=coord(x,z),ground=Byte.toUnsignedInt(chunk.heights[i]);
                if (chunk.water[i]>ground+1 || chunk.ice[i] && ground<SEA_LEVEL-1
                    || !treeSoil(chunk.materials[i]) && !chunk.materials[i].equals("sand") || carved(x,ground,z)) continue;
                boolean besideWater=false;
                for (int[] direction : CARDINALS) {
                    var neighbor=raw(x+direction[0],z+direction[1]);
                    if (neighbor.surface()<ground && ground<neighbor.water()-(neighbor.ice()?1:0)) besideWater=true;
                }
                if (!besideWater) continue;
                Map<Integer,String> column=chunk.features.get(i);
                boolean clear=true;
                for (int dy=1;dy<=height;dy++) if (column!=null && column.containsKey(ground+dy)) clear=false;
                if (clear) for (int dy=1;dy<=height;dy++) putFeature(chunk,x0,z0,x,ground+dy,z,"sugar.cane");
            }
        }
    }

    private static boolean includesJungle(Chunk chunk) {
        for (byte biome : chunk.biomes) if (biome==JUNGLE) return true;
        return false;
    }

    private void fillVines(Chunk chunk,long cx,long cz) {
        chunk.vineFacings=new HashMap<>();
        boolean jungleNearby=false;
        for (int dz=-1;dz<=1 && !jungleNearby;dz++) for (int dx=-1;dx<=1 && !jungleNearby;dx++) {
            jungleNearby=includesJungle(chunk(cx+dx,cz+dz));
        }
        if (!jungleNearby) return;
        long x0=cx*SIZE,z0=cz*SIZE;
        for (int[] offset : VINE_SOURCES) {
            long sx=cx+offset[0],sz=cz+offset[1];
            Chunk neighbor=chunk(sx,sz);
            if (neighbor.features==null) fillFeatures(neighbor,sx,sz);
            for (int i=0;i<AREA;i++) {
                long hostX=sx*SIZE+(i&15),hostZ=sz*SIZE+(i>>>4);
                if (hostX<x0-1 || hostX>x0+SIZE || hostZ<z0-1 || hostZ>z0+SIZE) continue;
                var hosts=neighbor.features.get(i);
                if (hosts==null) continue;
                for (int top : new java.util.TreeSet<>(hosts.keySet())) {
                    String host=hosts.get(top);
                    boolean leaf=host.equals("jungle.leaves");
                    if (!leaf && !host.equals("jungle.log")) continue;
                    for (int side=0;side<CARDINALS.length;side++) {
                        long x=hostX+CARDINALS[side][0],z=hostZ+CARDINALS[side][1];
                        if (x<x0 || x>=x0+SIZE || z<z0 || z>=z0+SIZE) continue;
                        int roll=Integer.remainderUnsigned(hash(seed,hostX,hostZ,0x782eda13 ^ (top*4+side)),1000);
                        if (roll>=(leaf?58:135)) continue;
                        int length=leaf && roll<38 ? 3+roll%5 : 1+roll%2;
                        int index=coord(x,z);
                        var target=chunk.features.get(index);
                        for (int y=top;y>top-length;y--) {
                            int cell=y*AREA+index;
                            if (y<=Byte.toUnsignedInt(chunk.heights[index]) || y<chunk.water[index]
                                || chunk.ice[index] && y==SEA_LEVEL-1 || target!=null && target.containsKey(y)
                                || chunk.vineFacings.containsKey(cell)) break;
                            chunk.vineFacings.put(cell,VINE_FACINGS[side]);
                        }
                    }
                }
            }
        }
    }

    private double vegetationRoll(long x,long z,int salt) {
        return Integer.toUnsignedLong(hash(seed,x,z,salt))/4294967296.0;
    }

    private static int canopyCover(Map<Integer,String> column,int ground) {
        if (column==null) return 0;
        int leaves=0;
        for (var block : column.entrySet()) {
            if (block.getKey()<=ground+14 && block.getValue().endsWith(".leaves") && ++leaves==2) break;
        }
        return leaves;
    }

    private boolean gentleSlope(long x,long z,int ground) {
        for (int[] d : CARDINALS) if (Math.abs(surface(x+d[0],z+d[1])-ground)>1) return false;
        return true;
    }

    private void fillGroundVegetation(Chunk chunk,long cx,long cz) {
        chunk.groundPlants=new HashMap<>();
        var cave=carve(cx,cz,chunk);
        for (int i=0;i<AREA;i++) {
            int biome=chunk.biomes[i],ground=Byte.toUnsignedInt(chunk.heights[i]),y=ground+1,cell=y*AREA+i;
            var profile=BiomeVegetation.PROFILES[biome];
            if (profile!=null && chunk.riverBanks[i]) profile=BiomeVegetation.BANK;
            var column=chunk.features.get(i);
            if (profile==null || chunk.ice[i] || chunk.water[i]>y || (!chunk.turf[i] && !treeSoil(chunk.materials[i]))
                || column!=null && column.containsKey(y) || chunk.vineFacings.containsKey(cell)
                || cave.carved(i,ground)) continue;

            long x=cx*SIZE+(i&15),z=cz*SIZE+(i>>>4);
            int cover=canopyCover(column,ground);
            double fx=x/BiomeVegetation.FLOWER_SCALE,fz=z/BiomeVegetation.FLOWER_SCALE;
            double flowerPatch=Math.max(0,(noise(fx,fz,0x1975bc8a)-.20)*11.5);
            double flowerShade=cover==2 ? (biome==DARK_OAK ? 0 : .34) : cover==1 ? .68 : 1;
            if (vegetationRoll(x,z,0x1d4f9173)<profile.flowers()*flowerPatch*flowerShade) {
                int species=Integer.remainderUnsigned(hash(seed,(long)Math.floor(fx+.5),(long)Math.floor(fz+.5),0x4c51d07a),
                    profile.species().length);
                chunk.groundPlants.put(cell,profile.species()[species]);
                continue;
            }

            double grassPatch=Math.max(0,1+2.65*noise(x/BiomeVegetation.GRASS_SCALE,z/BiomeVegetation.GRASS_SCALE,0x17c2a6d3));
            double grassShade=cover==2 ? .58 : cover==1 ? .83 : 1;
            if (vegetationRoll(x,z,0x7f315ea8)>=profile.grass()*grassPatch*grassShade) continue;
            boolean tall=vegetationRoll(x,z,0x5ff12736)<profile.tall()*(cover==2 ? .25 : cover==1 ? .60 : 1)
                && (column==null || !column.containsKey(y+1)) && !chunk.vineFacings.containsKey(cell+AREA)
                && (biome!=10 && biome!=11 || gentleSlope(x,z,ground));
            chunk.groundPlants.put(cell,tall ? "tall.grass" : "short.grass");
            if (tall) chunk.groundPlants.put(cell+AREA,"tall.grass");
        }
    }

    String decoration(long x,int y,long z) {
        long cx=Math.floorDiv(x,SIZE), cz=Math.floorDiv(z,SIZE);
        Chunk chunk=chunk(cx,cz);
        int i=coord(x,z),h=Byte.toUnsignedInt(chunk.heights[i]);
        if (y<=h || y<chunk.water[i] || y>h+36 && y!=SEA_LEVEL-1) return null;
        if (chunk.features==null) fillFeatures(chunk,cx,cz);
        var values=chunk.features.get(i);
        if (values!=null && values.containsKey(y)) return values.get(y);
        if (chunk.vineFacings==null) fillVines(chunk,cx,cz);
        int cell=y*AREA+i;
        if (chunk.vineFacings.containsKey(cell)) return "vine";
        if (y>h+2) return null;
        if (chunk.groundPlants==null) fillGroundVegetation(chunk,cx,cz);
        return chunk.groundPlants.get(cell);
    }

    String vineFacing(long x,int y,long z) { return at(x,z).vineFacings.get(y*AREA+coord(x,z)); }

    int cocoaAge(long x,int y,long z) { return at(x,z).cocoaAges.getOrDefault(y*AREA+coord(x,z),0); }

    public String blockIdAt(long x,int y,long z) {
        if (y < 0 || y >= TOP) return null;
        long cx = Math.floorDiv(x,SIZE), cz = Math.floorDiv(z,SIZE);
        Chunk chunk = chunk(cx,cz);
        int index = coord(x,z), h = Byte.toUnsignedInt(chunk.heights[index]);
        if (y == 0) return "bedrock";
        if (y>h && y<chunk.water[index]) return "water";
        if (y<=178) {
            CaveGeneration.Data data=carve(cx,cz,chunk);
            var spans=data.pools.get(index);
            if (spans!=null) for (var span : spans) if (y>=span.start() && y<span.end()) return span.fluid();
            if (data.carved(index,y)) return null;
        }
        if (y>h) return decoration(x,y,z);
        String material=chunk.materials[index];
        if (y == h) return chunk.turf[index] ? "grass.block" : material;
        if (y >= h-3) return switch (material) {
            case "sand" -> y==h-1?"sand":"stone";
            case "stone","gravel" -> "stone";
            default -> "dirt";
        };
        if (chunk.positions == null) fillOres(cx,cz,chunk);
        int low=0, high=chunk.positions.length-1, target=y*AREA+index;
        while (low<=high) {
            int m = (low+high) >>> 1, position = Short.toUnsignedInt(chunk.positions[m]);
            if (position == target) return ORES[chunk.kinds[m]].id;
            if (position < target) low=m+1;
            else high=m-1;
        }
        return "stone";
    }
    private void fillOres(long cx,long cz,Chunk chunk) {
        var ores = new TreeMap<Integer,Integer>();
        long x0 = cx*SIZE, z0 = cz*SIZE;
        for (int kind=0;kind<ORES.length;kind++) {
            Ore ore = ORES[kind];
            for (long ax=cx-1;ax<=cx+1;ax++) for (long az=cz-1;az<=cz+1;az++) {
                Sequence random = new Sequence(hash(seed,ax,az,0x31a9321f+kind*12347));
                if (kind == 6 && random.next(4) != 0) continue;
                for (int attempt=0;attempt<ore.attempts;attempt++) {
                    long x=ax*SIZE+random.next(SIZE), z=az*SIZE+random.next(SIZE);
                    int y=(int)(kind == 5 ? 1+random.next(15)+random.next(16) : ore.min+random.next(ore.max-ore.min+1));
                    Sequence grow = new Sequence((int)random.next(4294967296L));
                    if (x<x0-2 || x>=x0+SIZE+2 || z<z0-2 || z>=z0+SIZE+2 || y>surface(x,z)-6) continue;
                    var vein = new ArrayList<int[]>();
                    boolean[] seen = new boolean[125];
                    vein.add(new int[3]);
                    seen[62] = true;
                    for (int i=0;i<ore.size*8 && vein.size()<ore.size;i++) {
                        int[] parent = vein.get((int)grow.next(vein.size())), step = STEPS[(int)grow.next(STEPS.length)];
                        int u=parent[0]+step[0],v=parent[1]+step[1],w=parent[2]+step[2];
                        if (Math.max(Math.abs(u),Math.max(Math.abs(v),Math.abs(w)))>2) continue;
                        int slot=(u+2)*25+(v+2)*5+w+2;
                        if (seen[slot]) continue;
                        seen[slot] = true;
                        vein.add(new int[]{u,v,w});
                    }
                    for (int[] point : vein) {
                        long vx=x+point[0],vz=z+point[2];
                        int vy=y+point[1];
                        if (vx<x0 || vx>=x0+SIZE || vz<z0 || vz>=z0+SIZE || vy<=0) continue;
                        int index=coord(vx,vz);
                        if (vy < Byte.toUnsignedInt(chunk.heights[index])-3) ores.putIfAbsent(vy*AREA+index,kind);
                    }
                }
            }
        }
        chunk.positions = new short[ores.size()]; chunk.kinds = new byte[ores.size()];
        int i=0;
        for (var entry : ores.entrySet()) {
            chunk.positions[i] = entry.getKey().shortValue();
            chunk.kinds[i++] = entry.getValue().byteValue();
        }
    }
}
