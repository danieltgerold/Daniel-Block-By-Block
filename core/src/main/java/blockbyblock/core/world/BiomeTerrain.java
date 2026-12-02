package blockbyblock.core.world;

/** World-coordinate climate and height profiles shared with biome-terrain.js. */
final class BiomeTerrain {
    static final int SEA_LEVEL = 63;
    interface Noise { double sample(double x, double z, int salt); }
    interface Channel { double sample(double scale, int salt); }
    record Site(int surface, int biome, int water, boolean ice, String material, boolean riverBank, boolean turf) {}

    private BiomeTerrain() {}
    private static double mix(double a, double b, double t) { return a+(b-a)*t; }
    private static double ramp(double a,double b,double v) {
        double t=Math.max(0,Math.min(1,(v-a)/(b-a)));
        return t*t*(3-2*t);
    }
    private static double sq(double v) { return v*v; }
    private static double meander(Noise n,long x,long z) {
        return n.sample(x/195.0,z/195.0,0x5f1c23b7)+.29*n.sample(x/81.0,z/81.0,0x313b495d)-.045;
    }

    static Site column(Noise noise,long x,long z) {
        Channel n=(scale,salt)->noise.sample(x/scale,z/scale,salt);
        double variation=.8*n.sample(710,0x152aff07)+.3*n.sample(146,0x59827b35);
        double c=n.sample(715,0x07037a6b)+.23*n.sample(252,0x82bc321)+.08*variation;
        double t=.87*n.sample(672,0x1642bb81)+.25*n.sample(251,0x774ac239)+.11*variation;
        double m=.85*n.sample(517,0x3cbf8977)+.28*n.sample(212,0x608b241)+.09*variation;
        double r=.77*n.sample(465,0x2cd53101)+.32*n.sample(191,0x5c83e199);
        double ridge=1-.84*Math.abs(n.sample(130,0x71be214f));
        double hill=n.sample(77,0x6a3e8129), detail=n.sample(24,0x5bf0c1ad);
        double rolling=66+14*Math.max(0,c+.08)+(5+3*ramp(.08,.5,r))*hill+1.8*detail;
        double foothills=ramp(.1,.54,r)*ramp(-.1,.36,c)*(18+14*ridge);
        double peaks=ramp(.34,.74,r)*ramp(.12,.52,c)*(35+59*ridge);
        double shelf=62-32*ramp(-.23,-.86,c)+hill*2+detail;
        double elevation=mix(shelf,rolling+foothills+peaks,ramp(-.26,-.055,c));
        double h=elevation, patch=n.sample(18,0x11022e37);
        int water=0, biome=0;
        boolean riverBank=false;
        if (c<-.165 && h<62.5) {
            biome=t<-.44 ? 18:17;
            water=SEA_LEVEL;
        } else {
            if (elevation<77 && c>-.27) {
                double gradient=Math.sqrt(sq(meander(noise,x+2,z)-meander(noise,x-2,z))
                    +sq(meander(noise,x,z+2)-meander(noise,x,z-2)))/4;
                double distance=Math.abs(meander(noise,x,z))/Math.max(.0025,gradient);
                double wet=1-ramp(71,77,elevation);
                double radius=(4.35+1.25*variation)*(.55+.45*wet);
                double bed=61-2.85*(1-ramp(0,radius,distance));
                double bank=1-ramp(radius,radius+4.5,distance);
                h=mix(elevation,Math.min(elevation,bed),bank*wet);
                riverBank=distance<radius+2.5 && wet>.6 && h<65.5;
                if (distance<=radius && h<61.5) {
                    biome=t<-.49 ? 20:19;
                    water=SEA_LEVEL;
                }
            }
            if (water==0) {
                if (c<-.045 && h<67.5) biome=16;
                else if (h>=109 && r>.32) biome=11;
                else if (h>=80 && r>.2) biome=10;
                else if (t<-.61 && variation>.17 && m<.26) biome=15;
                else if (t<-.49 && (h>70 || t<-.65) && m<.25) biome=12;
                else if (t<-.37) biome=m>-.075 ? 14:13;
                else if (t<-.16 && m>-.14) biome=m>.27 ? 6:5;
                else if (t>.46 && m<-.28) biome=8;
                else if (t>.34 && m>.28) biome=9;
                else if (t>.34 && m<-.07) biome=7;
                else if (m>.38) biome=4;
                else if (m>-.055) biome=variation<-.19 ? 2 : variation<.17 ? 3:1;
            }
        }
        int surface=Math.max(24,Math.min(175,(int)Math.round(h)));
        boolean ice=water!=0 && (biome==18 || biome==20 && surface<=SEA_LEVEL-3) && patch>(biome==18 ? -.23 : -.04);
        String material="grass.block";
        if (biome==8 || biome==16 && r<.32) material="sand";
        if (riverBank && water==0 && biome!=8 && biome!=16) material=patch>.15?"sand":patch<-.22?"gravel":"dirt";
        if (water!=0) material=patch+.35*variation>.08 ? "sand" : biome>=19 && patch<-.28 ? "dirt":"gravel";
        if (biome==16 && r>=.32) material=r+patch*.18>.55 ? "stone":"gravel";
        if (biome==6) material=patch>-.44 ? "podzol":"dirt";
        if (biome==5 && patch<-.47) material="dirt";
        if (biome==10 || biome==11) {
            if (biome==11 && (surface>133-25*t+8*patch || surface>107 && t<-.35)) material="snow.block";
            else if (biome==11 || patch<-.06) material=patch<-.45 ? "gravel":"stone";
        }
        if (biome==12 || biome==15) material=patch<-.55 ? "grass.block":"snow.block";
        boolean turf=biome==16 && surface>=65 && c>-.12 && r<.42 && patch>-.14
            || biome==11 && !material.equals("snow.block") && surface<=124 && patch>.25;
        return new Site(surface,biome,water,ice,material,riverBank,turf);
    }
}

