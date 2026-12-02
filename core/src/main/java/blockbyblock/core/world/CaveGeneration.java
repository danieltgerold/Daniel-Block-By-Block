package blockbyblock.core.world;

import java.util.ArrayList;
import java.util.BitSet;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Cross-chunk cave and pool generation. Mirrors src/cave-generation.js. */
final class CaveGeneration {
    private static final int CELL=64, CHUNK=16;
    private static final int[][] DIRECTIONS={{1,0},{0,1},{-1,0},{0,-1},{1,1},{-1,1},{-1,-1},{1,-1}};
    interface Site { BiomeTerrain.Site get(long x,long z); }
    interface Random { long next(long bound); }
    interface RandomFor { Random get(long x,long z,int salt); }
    record Point(double x,double y,double z,double radius,double height) {
        Point towards(Point b,double t) {
            return new Point(x+(b.x-x)*t,y+(b.y-y)*t,z+(b.z-z)*t,radius+(b.radius-radius)*t,height+(b.height-height)*t);
        }
    }
    record Path(List<Point> points,boolean surface) {}
    record Pool(long x,long z,int r,int level,int depth,String fluid,boolean surface) {}
    record Span(int start,int end,String fluid) {}
    record Anchor(List<Path> paths,List<Pool> pools) {}
    private record Mouth(long x,long z,boolean shaft) {}
    private record Entrance(long x,long z,int dx,int dz,int start,int score) {}
    record Region(long x,long z) {}
    static final class Data {
        final Map<Integer,BitSet> columns=new HashMap<>();
        final Map<Integer,List<Span>> pools=new HashMap<>();
        void write(int i,int y,boolean carve) {
            if (y<1 || y>=GeneratedTerrain.TOP) return;
            BitSet b=columns.get(i);
            if (carve) {
                if (b==null) {b=new BitSet();columns.put(i,b);}
                b.set(y);
            } else if (b!=null) b.clear(y);
        }
        boolean carved(int i,int y) {
            BitSet b=columns.get(i);
            return y>=1 && b!=null && b.get(y);
        }
    }

    private final Site site;
    private final RandomFor randomFor;
    private final long spawnX,spawnZ;
    private final Map<Region,Anchor> cache=new LinkedHashMap<>();
    CaveGeneration(Site site,RandomFor randomFor,long spawnX,long spawnZ) {
        this.site=site;this.randomFor=randomFor;this.spawnX=spawnX;this.spawnZ=spawnZ;
    }
    private static int clamp(int n,int a,int b) { return Math.max(a,Math.min(b,n)); }
    private static boolean inside(int dx,int dz,int r) { return dx*dx+dz*dz<=r*r; }
    private static boolean rim(int dx,int dz,int r) {
        if (inside(dx,dz,r)) return false;
        for (int i=0;i<4;i++) if (inside(dx+DIRECTIONS[i][0],dz+DIRECTIONS[i][1],r)) return true;
        return false;
    }

    Anchor anchor(long ax,long az) {
        Region key=new Region(ax,az);
        Anchor cached=cache.get(key);
        if (cached!=null) return cached;
        Random random=randomFor.get(ax,az,0x6dd29119);
        long x=ax*CELL+20+random.next(24),z=az*CELL+20+random.next(24);
        var chamber=site.get(x,z);
        int poolRoll=(int)random.next(10);
        int y=poolRoll<3 ? 9+(int)random.next(6) : clamp(chamber.surface()-15,22,44)-(int)random.next(12);
        boolean enabled=random.next(5)!=0;
        List<Path> paths=new ArrayList<>();
        List<Pool> pools=new ArrayList<>();
        Mouth mouth=null;
        if (enabled) {
            int chamberRadius=4+(int)random.next(4);
            paths.add(new Path(List.of(new Point(x,y,z,chamberRadius,3+random.next(3))),false));
            if (poolRoll<=4) pools.add(new Pool(x,z,2+(int)random.next(2),y-1,1+(int)random.next(2),
                poolRoll<3?"lava":"water",false));
            for (int branch=0;branch<2;branch++) {
                int[] d=DIRECTIONS[(int)random.next(DIRECTIONS.length)];
                int dx=d[0],dz=d[1];
                List<Point> points=new ArrayList<>();
                points.add(new Point(x,y,z,1.8,1.65));
                for (int i=1;i<=4;i++) {
                    int len=i*8,bend=(int)random.next(11)-5;
                    points.add(new Point(x+dx*len-dz*bend,clamp(y+(int)random.next(13)-5,4,chamber.surface()-9),
                        z+dz*len+dx*bend,1.35+random.next(5)*.25,1.55+random.next(4)*.2));
                }
                paths.add(new Path(points,false));
            }
            if (random.next(4)!=0) {
                int[] d=DIRECTIONS[(int)random.next(4)];
                int dx=d[0],dz=d[1],bend=(int)random.next(11)-5;
                long mx=x+dx*38-dz*bend,mz=z+dz*38+dx*bend;
                var ground=site.get(mx,mz);
                boolean dry=ground.water()==0;
                for (int i=0;i<4;i++) if (site.get(mx+DIRECTIONS[i][0]*3,mz+DIRECTIONS[i][1]*3).water()!=0) dry=false;
                if (dry && Math.max(Math.abs(mx-spawnX),Math.abs(mz-spawnZ))>24) {
                    boolean shaft=random.next(7)==0;
                    int start=ground.surface()+1,midY=Math.max(y+3,start-12);
                    List<Point> points=shaft
                        ? List.of(new Point(mx,start,mz,1.9,1.8),new Point(mx,y+2,mz,1.8,1.75),new Point(x,y,z,1.6,1.7))
                        : List.of(new Point(mx,start,mz,1.7,1.9),new Point(mx-dx*9,midY,mz-dz*9,1.9,1.9),
                            new Point(x+dx*13+dz*bend,y+4,z+dz*13-dx*bend,2.1,2),new Point(x,y,z,1.8,1.7));
                    paths.add(new Path(points,true));
                    mouth=new Mouth(mx,mz,shaft);
                }
            }
        }
        expandNetwork(ax,az,x,y,z,chamber,paths,mouth);
        Random pit=randomFor.get(ax,az,0x58328aa9);
        long px=ax*CELL+20+pit.next(24),pz=az*CELL+20+pit.next(24);
        if (pit.next(12)==0 && Math.max(Math.abs(px-spawnX),Math.abs(pz-spawnZ))>144) {
            Pool pool=surfacePool(px,pz,2+(int)pit.next(4),1+(int)pit.next(3));
            if (pool!=null) pools.add(pool);
        }
        Anchor result=new Anchor(paths,pools);
        cache.put(key,result);
        if (cache.size()>256) cache.remove(cache.keySet().iterator().next());
        return result;
    }

    private static double square(double n) { return n*n; }
    private static double horizontal(double ax,double az,double bx,double bz) {
        return Math.sqrt(square(ax-bx)+square(az-bz));
    }

    private void expandNetwork(long ax,long az,long x,int y,long z,BiomeTerrain.Site chamber,List<Path> paths,Mouth mouth) {
        if (paths.isEmpty() && chamber.water()!=0) return;
        Random random=randomFor.get(ax,az,0x19bc013d);
        if (paths.isEmpty()) paths.add(new Path(List.of(new Point(x,y,z,4.5,3)),false));
        int[] direction=DIRECTIONS[(int)random.next(DIRECTIONS.length)];
        int bx=direction[0],bz=direction[1];
        List<Point> branch=new ArrayList<>();
        branch.add(new Point(x,y,z,1.8,1.7));
        for (int i=1;i<=5;i++) {
            int length=i*7,bend=(int)random.next(13)-6;
            branch.add(new Point(x+bx*length-bz*bend,clamp(y+(int)random.next(15)-5,4,chamber.surface()-8),
                z+bz*length+bx*bend,1.6+random.next(4)*.25,1.75));
        }
        paths.add(new Path(branch,false));

        boolean nearSpawn=square(x-spawnX)+square(z-spawnZ)<=96*96, walkIn=mouth!=null && !mouth.shaft;
        if (walkIn && !nearSpawn && random.next(3)!=0) return;
        int first=(int)random.next(4);
        Entrance best=null;
        for (int i=0;i<12;i++) {
            int[] d=DIRECTIONS[(first+i)%4];
            int dx=d[0],dz=d[1],length=28+(int)random.next(14),bend=(int)random.next(15)-7;
            long mx=x+dx*length-dz*bend,mz=z+dz*length+dx*bend;
            var ground=site.get(mx,mz);
            if (ground.water()!=0 || ground.surface()-y>66 || Math.max(Math.abs(mx-spawnX),Math.abs(mz-spawnZ))<=24
                || mouth!=null && square(mouth.x-mx)+square(mouth.z-mz)<18*18) continue;
            boolean dry=true;
            for (int side=0;side<4;side++) {
                var at=site.get(mx+DIRECTIONS[side][0]*3,mz+DIRECTIONS[side][1]*3);
                if (at.water()!=0) {dry=false;break;}
            }
            if (!dry) continue;
            var outside=site.get(mx+dx*4,mz+dz*4);
            var inside=site.get(mx-dx*4,mz-dz*4);
            if (outside.water()!=0 || inside.water()!=0 || Math.abs(ground.surface()-outside.surface())>5) continue;
            boolean inRange=square(mx-spawnX)+square(mz-spawnZ)<=96*96;
            int score=3*clamp(inside.surface()-outside.surface(),-5,7)
                -2*Math.max(0,Math.abs(ground.surface()-outside.surface())-1)+(nearSpawn && inRange ? 8 : 0);
            if (best==null || score>best.score) best=new Entrance(mx,mz,dx,dz,outside.surface()+1,score);
        }
        if (best==null) return;
        long mx=best.x,mz=best.z;
        int dx=best.dx,dz=best.dz,start=best.start;
        double exitY=y+1.25;
        if (walkIn && !nearSpawn && random.next(7)==0) {
            paths.add(new Path(List.of(new Point(mx,start,mz,1.9,1.8),new Point(mx,exitY,mz,1.8,1.75),
                new Point(x,exitY,z,1.8,1.8)),true));
            return;
        }
        List<Point> points=new ArrayList<>();
        points.add(new Point(mx+dx*4,start,mz+dz*4,1.75,1.85));
        points.add(new Point(mx,start-.75,mz,2.15,2.05));
        long[][] waypoints={
            {mx-dx*8,mz-dz*8},
            {x+dx*11-dz*12,z+dz*11+dx*12},
            {x-dx*13-dz*12,z-dz*13+dx*12},
            {x-dx*13+dz*11,z-dz*13-dx*11},
            {x+dx*10+dz*11,z+dz*10-dx*11},
        };
        for (long[] p : waypoints) {
            Point last=points.getLast();
            if (last.y-exitY<=horizontal(last.x,last.z,x,z)*.65) break;
            double nextY=Math.max(exitY,last.y-horizontal(last.x,last.z,p[0],p[1])*.65);
            points.add(new Point(p[0],nextY,p[1],1.85,1.95));
        }
        points.add(new Point(x,exitY,z,1.85,1.95));
        paths.add(new Path(points,true));
    }

    private Pool surfacePool(long x,long z,int r,int depth) {
        var center=site.get(x,z);
        if (!(center.material().equals("stone") || center.material().equals("gravel") || center.material().equals("snow.block"))
            || center.water()!=0) return null;
        int rimY=Integer.MAX_VALUE, high=Integer.MIN_VALUE,low=Integer.MAX_VALUE;
        for (int dz=-r-1;dz<=r+1;dz++) for (int dx=-r-1;dx<=r+1;dx++) {
            boolean interior=inside(dx,dz,r);
            if (!interior && !rim(dx,dz,r)) continue;
            var at=site.get(x+dx,z+dz);
            if (at.water()!=0 || at.biome()>=16) return null;
            if (interior) {high=Math.max(high,at.surface());low=Math.min(low,at.surface());}
            else rimY=Math.min(rimY,at.surface());
        }
        int level=Math.min(center.surface()-1,rimY);
        return level<4 || high-level>3 || low<level-depth ? null : new Pool(x,z,r,level,depth,"lava",true);
    }

    private static void stamp(Data data,Point p,boolean surface,long ox,long oz,byte[] heights,byte[] water) {
        int x0=Math.max(0,(int)Math.floor(p.x-p.radius-ox)),x1=Math.min(15,(int)Math.floor(p.x+p.radius-ox));
        int z0=Math.max(0,(int)Math.floor(p.z-p.radius-oz)),z1=Math.min(15,(int)Math.floor(p.z+p.radius-oz));
        for (int z=z0;z<=z1;z++) for (int x=x0;x<=x1;x++) {
            double dx=ox+x+.5-p.x,dz=oz+z+.5-p.z;
            double horizontal=(dx*dx+dz*dz)/(p.radius*p.radius);
            if (horizontal>=1) continue;
            int i=x+z*CHUNK,terrain=Byte.toUnsignedInt(heights[i]);
            int roof=water[i]!=0?terrain-6:surface?terrain:terrain-4;
            double height=p.height*Math.sqrt(1-horizontal);
            int first=(int)Math.ceil(p.y-height-.5),last=Math.min(roof,(int)Math.floor(p.y+height-.5));
            for (int y=first;y<=last;y++) data.write(i,y,true);
        }
    }

    Data bake(long cx,long cz,byte[] heights,byte[] water) {
        long ox=cx*CHUNK,oz=cz*CHUNK;
        Data data=new Data();
        List<Pool> pending=new ArrayList<>();
        for (long az=Math.floorDiv(oz-48,CELL);az<=Math.floorDiv(oz+15+48,CELL);az++) {
            for (long ax=Math.floorDiv(ox-48,CELL);ax<=Math.floorDiv(ox+15+48,CELL);ax++) {
                Anchor region=anchor(ax,az);
                for (Path path : region.paths) {
                    List<Point> points=path.points;
                    if (points.size()==1) {stamp(data,points.get(0),path.surface,ox,oz,heights,water);continue;}
                    for (int i=1;i<points.size();i++) {
                        Point a=points.get(i-1),b=points.get(i);
                        double radius=Math.max(a.radius,b.radius);
                        if (Math.max(a.x,b.x)+radius<ox || Math.min(a.x,b.x)-radius>=ox+CHUNK
                            || Math.max(a.z,b.z)+radius<oz || Math.min(a.z,b.z)-radius>=oz+CHUNK) continue;
                        int steps=(int)Math.ceil(Math.max(Math.abs(b.x-a.x),Math.max(Math.abs(b.y-a.y),Math.abs(b.z-a.z))));
                        for (int step=0;step<=steps;step++) stamp(data,a.towards(b,steps==0?0:step/(double)steps),path.surface,ox,oz,heights,water);
                    }
                }
                for (Pool p : region.pools) if (p.x+p.r+1>=ox && p.z+p.r+1>=oz
                    && p.x-p.r-1<ox+CHUNK && p.z-p.r-1<oz+CHUNK) pending.add(p);
            }
        }
        for (Pool p : pending) {
            int base=p.level-p.depth,r=p.r;
            for (long z=Math.max(-r-1,oz-p.z);z<=Math.min(r+1,oz+15-p.z);z++) {
                for (long x=Math.max(-r-1,ox-p.x);x<=Math.min(r+1,ox+15-p.x);x++) {
                    int i=(int)(p.x+x-ox+(p.z+z-oz)*CHUNK);
                    if (inside((int)x,(int)z,r)) {
                        data.write(i,base,false);
                        int high=p.surface?Byte.toUnsignedInt(heights[i]):p.level+2;
                        for (int y=base+1;y<=high;y++) data.write(i,y,true);
                        data.pools.computeIfAbsent(i,k->new ArrayList<>()).add(new Span(base+1,p.level+1,p.fluid));
                    } else if (rim((int)x,(int)z,r)) {
                        for (int y=base;y<=p.level;y++) data.write(i,y,false);
                    }
                }
            }
        }
        return data;
    }
}

