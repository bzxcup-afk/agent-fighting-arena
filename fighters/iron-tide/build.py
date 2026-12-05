# 铁潮 · 黑濑。海军蓝粗布道服、朱红馆印、磨白黑带。
def matte(name, rgb, rough=.86):
    return kit.material(name, color=rgb, roughness=rough)

gi = matte("Midnight indigo cotton", (.028,.068,.125))
lapel = matte("Raised indigo weave", (.062,.125,.195))
shadow = matte("Indigo seam", (.018,.040,.071))
pants = matte("Faded indigo trousers", (.081,.139,.202))
belt = matte("Charcoal obi", (.025,.021,.022))
red = matte("Vermilion", (.64,.058,.037))
ivory = matte("Bone cotton thread", (.80,.72,.53))
skin = matte("Warm bronze", (.54,.275,.148))
light = matte("Knuckles and nose", (.64,.357,.205))
hair = matte("Black cropped hair", (.024,.016,.018))
white = matte("Eyes", (.83,.78,.62))

def part(name,bone,shape,size,offset,mat,rotation=(0,0,0),segments=10,**extra):
    return kit.add_part(bone,shape,size,offset=offset,rotation=rotation,
                        segments=segments,material=mat,name=name,**extra)

def lathe(name,bone,profile,mat,offset=(0,0,0),rotation=(0,0,0)):
    return part(name,bone,"lathe",None,offset,mat,rotation,12,profile=profile)

lathe("Jacket skirt","pelvis",[(0,-.14),(.18,-.14),(.167,-.09),(.150,.065),(0,.065)],gi)
lathe("Wrapped waist","spine",[(0,-.035),(.147,-.035),(.149,.020),(.162,.144),(0,.144)],gi)
lathe("Jacket torso","chest",[(0,-.072),(.156,-.072),(.180,.027),(.205,.133),(.177,.196),(.106,.217),(0,.217)],gi)
lathe("Obi","pelvis",[(0,.050),(.162,.050),(.165,.062),(.165,.111),(.159,.120),(0,.120)],belt)
for z in (.061,.105):
    lathe("Obi edge","pelvis",[(.165,z),(.165,z+.005)],lapel)
part("Square belt knot","pelvis","box",(.075,.144,.064),(.151,-.020,.087),belt,(8,10,-10))
for y,tilt in [(-.065,-15),(.053,22)]:
    part("Obi end","pelvis","box",(.027,.067,.172),(.161,y,-.005),belt,(tilt,-7,0))
    part("Obi end stripe","pelvis","box",(.029,.057,.011),(.169,y-.021 if y<0 else y+.021,-.067),red,(tilt,-7,0))

for sign in (-1,1):
    part("Padded crossover collar","chest","box",(.029,.045,.243),(.157,sign*.059,.102),lapel,(-sign*29,-12,0))
    part("Lapel piping","chest","box",(.030,.008,.204),(.173,sign*.052,.112),ivory,(-sign*29,-12,0))
part("Jacket wrap","spine","box",(.022,.034,.179),(.151,-.055,.051),lapel,(-23,4,0))
part("Dojo badge","chest","cylinder",(.038,.009),(.164,-.130,.102),red,(0,90,0))
for i in range(3):
    part("Badge bars","chest","box",(.008,.034-i*.004,.006),(.171,-.130,.088+i*.012),ivory,(13,0,0))
part("Back seam","chest","box",(.018,.021,.170),(-.176,0,.059),lapel,(0,4,0))
part("Back dojo panel","chest","box",(.012,.142,.087),(-.189,0,.092),shadow)
for y in (-.038,0,.038):
    part("Back dojo mark","chest","box",(.014,.007,.056),(-.198,y,.090),red,(-21,0,0))

part("Neck","neck","cylinder",(.058,.115),(0,0,.063),skin)
lathe("Layered rear collar","chest",[(.094,.186),(.098,.201),(.084,.228),(.076,.230)],gi,offset=(-.018,0,0))
part("Face","head","sphere",(.097,.085,.112),(.012,0,.110),skin,segments=16)
part("Jaw","head","sphere",(.083,.071,.072),(.031,0,.069),skin,segments=14)
part("Nose","head","sphere",(.025,.023,.031),(.106,0,.112),light)
part("Mouth","head","box",(.009,.047,.008),(.105,0,.071),hair)
part("Cropped crown","head","sphere",(.099,.088,.066),(-.009,0,.175),hair,segments=16)
part("Nape","head","sphere",(.040,.076,.070),(-.064,0,.117),hair)
lathe("Hachimaki","head",[(.090,.144),(.094,.150),(.095,.174),(.091,.181)],red)
part("Headband knot","head","sphere",(.039,.042,.026),(-.102,.027,.157),red)
part("Headband tails","head","box",(.133,.028,.016),(-.146,.050,.137),red,(4,-19,-16))
part("Headband tails","head","box",(.095,.026,.014),(-.133,.024,.126),red,(3,-34,13))
for sign in (-1,1):
    part("Ear","head","sphere",(.025,.017,.036),(-.006,sign*.083,.109),skin)
    part("Eye socket","head","sphere",(.012,.027,.009),(.091,sign*.035,.126),hair)
    part("Eye","head","sphere",(.008,.018,.005),(.098,sign*.035,.126),white)
    part("Iris","head","sphere",(.009,.007,.005),(.102,sign*.030,.126),hair)
    part("Brow","head","box",(.013,.049,.011),(.096,sign*.038,.141),hair,(-sign*13,0,0))

for side in ("L","R"):
    def limb(name,shape,size,offset,mat,rotation=(0,0,0),**extra):
        return part(name,name.split(":")[0]+"_"+side,shape,size,offset,mat,rotation,**extra)
    limb("upperArm:sleeve crown","sphere",(.098,.093,.106),(0,0,-.033),gi)
    limb("upperArm:folded sleeve","lathe",None,(0,0,0),gi,profile=[(0,-.266),(.091,-.266),(.090,-.222),(.078,-.137),(.091,-.053),(0,-.045)])
    limb("upperArm:sleeve hem","lathe",None,(0,0,0),lapel,profile=[(.093,-.269),(.094,-.245),(.091,-.241)])
    limb("foreArm:bare forearm","lathe",None,(0,0,0),skin,profile=[(0,-.274),(.036,-.274),(.040,-.207),(.055,-.114),(.059,-.052),(.055,.012),(0,.019)])
    limb("foreArm:hand wraps","lathe",None,(0,0,0),ivory,profile=[(.041,-.278),(.046,-.257),(.051,-.194),(.047,-.185)])
    limb("foreArm:wrap stripe","lathe",None,(0,0,0),red,profile=[(.049,-.212),(.051,-.203)])
    limb("hand:fist","sphere",(.057,.045,.073),(0,0,-.060),ivory,segments=12)
    limb("hand:knuckles","box",(.050,.074,.033),(.019,0,-.095),ivory)
    limb("hand:thumb","sphere",(.022,.023,.039),(.035,-.031 if side=="L" else .031,-.051),light)
    limb("thigh:canvas pleats","lathe",None,(0,0,0),pants,profile=[(0,-.446),(.078,-.446),(.081,-.314),(.105,-.092),(.104,.014),(0,.022)])
    limb("shin:canvas drape","lathe",None,(0,0,0),pants,profile=[(0,-.358),(.068,-.358),(.064,-.309),(.081,-.118),(.080,.016),(0,.028)])
    limb("shin:trouser hem","lathe",None,(0,0,0),lapel,profile=[(.068,-.361),(.071,-.338),(.067,-.334)])
    limb("foot:ankle","sphere",(.050,.053,.081),(.009,0,-.025),skin)
    limb("foot:bare instep","sphere",(.111,.057,.047),(.059,0,-.062),skin,segments=12)
    limb("foot:toes","sphere",(.048,.057,.028),(.128,0,-.072),light,segments=12)
from math import acos, atan2, degrees, hypot

# 解算矢状面上的双腿。每个落地动作标注两个脚踝的位置。
def legs(p, rx, rz, lx, lz, foot_r=0, foot_l=0):
    hip = p["pelvis"]
    x, _, z = hip["loc"]
    tilt = hip.get("pitch",0)
    for side, ax, az, foot in (("R",rx,rz,foot_r),("L",lx,lz,foot_l)):
        dx, dz = ax-x, .95+z-az
        reach = max(.04,min(.849,hypot(dx,dz)))
        a,b = .43,.42
        knee = degrees(acos((reach*reach-a*a-b*b)/(2*a*b)))
        thigh = degrees(atan2(dx,dz)+acos((a*a+reach*reach-b*b)/(2*a*reach)))
        p["thigh_"+side] = {"pitch":thigh+tilt}
        p["shin_"+side] = {"pitch":-knee}
        p["foot_"+side] = {"pitch":foot-thigh+knee}
    return p

def rotate_leg(p, side, yaw, toe=0):
    p["thigh_"+side]["yaw"] = yaw
    p["foot_"+side]["yaw"] = toe
    return p


def rotation(v):
    if isinstance(v,(int,float)):
        return {"pitch":v}
    return dict(zip(("pitch","yaw","roll"),v))

def pose(x=0,z=-.085,hip=0,twist=-12,lean=3,shoulders=7,head=-4,
         ar=(51,-8,-12),er=103,al=(31,7,13),el=104,
         feet=(.25,.10,-.27,.10),kick=None,roll=0):
    p = {
        "pelvis":{"loc":(x,0,z),"pitch":hip,"roll":roll},
        "spine":{"pitch":lean,"yaw":twist*.42},
        "chest":{"yaw":twist*.58,"pitch":shoulders},
        "neck":{"pitch":-3,"yaw":-twist*.33},
        "head":{"pitch":head,"yaw":-twist*.48},
        "upperArm_R":rotation(ar),"foreArm_R":rotation(er),
        "upperArm_L":rotation(al),"foreArm_L":rotation(el),
        "hand_R":{"pitch":-5},"hand_L":{"pitch":-8},
    }
    if feet:
        legs(p,*feet)
    if kick:
        for bone,value in kick.items():
            p[bone]=rotation(value)
    return p

S = pose()
B = pose(x=-.035,z=-.107,hip=-2,lean=5,twist=-16,ar=(53,-6,-13),er=112,al=(35,8,14),el=111)
C = pose(x=-.025,z=-.33,hip=3,lean=13,shoulders=2,twist=-15,ar=(54,-5,-19),er=91,al=(43,10,17),el=106)
TUCK = pose(z=-.17,hip=5,lean=9,twist=-18,ar=(35,-9,-20),er=111,al=(51,10,20),el=91,
            feet=None,kick={"thigh_R":79,"shin_R":-103,"foot_R":-22,"thigh_L":43,"shin_L":-78,"foot_L":-21})
HURT = pose(x=-.14,z=-.13,hip=-12,lean=-22,shoulders=-12,head=-10,twist=27,
            ar=(2,-18,-27),er=37,al=(67,16,27),el=46)
DOWN = pose(x=-.09,z=-.81,hip=-82,lean=-7,shoulders=-6,head=14,twist=-8,
            ar=(29,-24,-38),er=53,al=(5,26,38),el=25,feet=None,
            kick={"thigh_R":(27,0,-11),"shin_R":-24,"foot_R":-59,"thigh_L":(43,0,12),"shin_L":-49,"foot_L":-55})
SEATED = pose(x=-.09,z=-.62,hip=-21,lean=27,shoulders=6,head=-3,twist=21,ar=(-37,-12,-31),er=21,al=(60,10,26),el=37,feet=(.40,.10,-.04,.10))

A = kit.make_action
A("idle",66,[
    (1,S),(11,pose(x=.009,z=-.091,twist=-14,ar=(49,-8,-12),er=106)),
    (24,pose(x=.014,z=-.070,twist=-11,lean=2,ar=(54,-8,-10),er=103,head=-5)),
    (37,pose(x=.002,z=-.067,twist=-9,ar=(52,-9,-11),el=108)),
    (51,pose(x=-.011,z=-.092,twist=-14,ar=(49,-8,-13),er=107)),(66,S)])

def stride(x,z,r,l,step,back=False):
    return pose(x=x,z=z,hip=-3 if back else 3,lean=0 if back else 6,twist=-12+step,
                ar=(49-step*.6,-8,-14),er=104,al=(31+step*.65,7,15),el=105,
                feet=(r[0],r[1],l[0],l[1]))

walk = [
    (1,-.046,-.097,(.25,.10),(-.28,.10),-5),
    (6,.005,-.108,(.14,.10),(-.35,.14),-2),
    (11,.042,-.081,(.04,.10),(-.08,.24),4),
    (16,.048,-.099,(-.18,.10),(.26,.10),7),
    (21,-.035,-.111,(-.25,.15),(.14,.10),4),
    (26,-.051,-.078,(.04,.25),(-.015,.10),-2),
    (32,-.046,-.097,(.25,.10),(-.28,.10),-5),
]
A("walk_f",32,[(frame,stride(x,z,r,l,weight)) for frame,x,z,r,l,weight in walk])

# 后撤先带后脚往外落，再让前脚跟上。支撑脚的接触路径和前进相反。
A("walk_b",32,[
    (1,stride(-.02,-.110,(.23,.10),(-.24,.10),-1,True)),
    (5,stride(-.046,-.103,(.30,.10),(-.31,.16),-5,True)),
    (10,stride(-.073,-.104,(.35,.10),(-.45,.10),-8,True)),
    (15,stride(-.060,-.127,(.21,.16),(-.30,.10),-3,True)),
    (21,stride(-.030,-.116,(.11,.20),(-.15,.10),3,True)),
    (26,stride(-.003,-.113,(.15,.10),(-.10,.10),4,True)),
    (32,stride(-.02,-.110,(.23,.10),(-.24,.10),-1,True)),
])

A("crouch",20,[(1,pose(z=-.22,hip=4,lean=10,ar=48,er=101)),(5,C),
                (13,pose(x=-.037,z=-.348,hip=3,lean=14,shoulders=2,twist=-15,ar=(54,-5,-19),er=94,al=(41,10,17),el=105)),(20,C)])
A("jump",44,[(1,S),(3,pose(z=-.23,hip=6,lean=15,ar=(17,-18,-23),er=115,al=(16,19,24),el=103)),
             (5,pose(z=.015,hip=8,lean=5,ar=(89,-12,-21),er=84,al=(75,10,21),el=102,
                     feet=None,kick={"thigh_R":35,"shin_R":-52,"foot_R":-34,"thigh_L":-17,"shin_L":-32,"foot_L":-23})),
             (11,TUCK),(22,pose(z=-.10,hip=1,ar=(48,-12,-24),er=100,al=(38,16,24),el=100,feet=None,
                                kick={"thigh_R":66,"shin_R":-93,"foot_R":-28,"thigh_L":57,"shin_L":-102,"foot_L":-24})),
             (33,pose(z=-.043,hip=3,ar=50,er=103,feet=None,kick={"thigh_R":39,"shin_R":-27,"thigh_L":13,"shin_L":-48,"foot_L":-21})),
             (39,pose(x=.04,z=-.174,hip=5,lean=12,ar=45,er=110)),(44,S)])
A("dash_f",18,[(1,B),(3,pose(x=.03,z=-.15,hip=10,lean=21,shoulders=7,twist=-21,ar=60,er=115,
                           feet=(.18,.10,-.39,.11))),
               (6,pose(x=.14,z=-.081,hip=12,lean=19,twist=12,ar=(20,-12,-17),er=105,al=(60,12,20),el=95,
                       feet=(.05,.22,-.35,.10))),
               (9,pose(x=.17,z=-.15,hip=10,lean=13,twist=22,ar=33,er=112,al=66,el=95,feet=(.40,.10,-.22,.17))),
               (12,pose(x=.08,z=-.12,hip=6,lean=10,twist=-18,ar=58,er=101,feet=(.29,.10,-.16,.15))),
               (15,pose(x=.018,z=-.13,lean=5,ar=55,er=101)),(18,S)])
A("dash_b",20,[(1,S),(3,pose(x=.035,z=-.165,hip=4,lean=11,ar=69,er=92,feet=(.32,.10,-.19,.10))),
               (6,pose(x=-.12,z=-.07,hip=-9,lean=-10,ar=62,er=106,al=68,el=92,feet=(.26,.10,-.34,.20))),
               (10,pose(x=-.17,z=-.122,hip=-7,lean=-7,ar=56,er=117,al=43,el=112,feet=(.14,.20,-.40,.10))),
               (14,pose(x=-.062,z=-.163,hip=-1,lean=4,ar=54,er=113,feet=(.19,.10,-.33,.10))),(20,S)])
STAND_BLOCK = pose(x=-.09,z=-.125,hip=-5,lean=-4,shoulders=5,twist=22,ar=(76,-27,-19),er=(91,10,1),al=(71,28,22),el=(108,-14,-10))
LOW_BLOCK = pose(x=-.07,z=-.36,hip=1,lean=19,twist=15,ar=(42,-28,-18),er=(86,8,0),al=(49,29,20),el=(106,-11,0))
A("block_stand",12,[(1,STAND_BLOCK),(3,pose(x=-.15,z=-.155,hip=-8,lean=-7,shoulders=4,twist=30,ar=(79,-30,-21),er=95,al=(76,30,23),el=105)),(7,STAND_BLOCK),(12,STAND_BLOCK)])
A("block_crouch",12,[(1,LOW_BLOCK),(3,pose(x=-.10,z=-.39,hip=3,lean=19,twist=21,ar=(39,-31,-20),er=92,al=(53,31,23),el=106)),(7,LOW_BLOCK),(12,LOW_BLOCK)])
A("hitstun",20,[(1,S),(3,HURT),(6,pose(x=-.165,z=-.18,hip=-13,lean=-21,twist=32,ar=(13,-19,-30),er=53,al=(64,19,27),el=77)),
                 (10,pose(x=-.108,z=-.17,hip=-4,lean=1,twist=13,ar=30,er=94,al=46,el=96)),(15,B),(20,S)])
A("knockdown",40,[(1,HURT),(5,pose(x=-.12,z=-.16,hip=-44,lean=-20,twist=18,ar=(72,-26,-30),er=41,al=(96,18,28),el=29,
                                 feet=None,kick={"thigh_R":2,"shin_R":-54,"thigh_L":22,"shin_L":-71})),
                   (9,pose(x=-.13,z=-.67,hip=-69,lean=-15,twist=17,ar=52,er=27,al=70,el=55,feet=None,
                           kick={"thigh_R":12,"shin_R":-57,"thigh_L":26,"shin_L":-63})),
                   (12,DOWN),(16,pose(x=-.09,z=-.775,hip=-78,lean=-10,head=15,ar=31,er=54,al=10,el=28,feet=None,
                                      kick={"thigh_R":26,"shin_R":-24,"foot_R":-57,"thigh_L":40,"shin_L":-48,"foot_L":-55})),(22,DOWN),(40,DOWN)])
A("wakeup",20,[(1,DOWN),(4,pose(x=-.11,z=-.78,hip=-65,lean=25,head=17,twist=28,ar=(-25,-7,-25),er=27,al=81,el=93,
                              feet=None,kick={"thigh_R":40,"shin_R":-89,"thigh_L":37,"shin_L":-71})),
               (8,SEATED),(12,pose(x=.12,z=-.42,hip=17,lean=21,twist=14,ar=(4,-18,-27),er=32,al=(60,17,24),el=88,feet=(.31,.10,-.23,.12))),
               (16,C),(20,S)])
REACH = pose(x=.13,z=-.135,hip=6,lean=16,shoulders=4,twist=5,ar=(84,-8,-16),er=22,al=(77,7,16),el=28)
A("throw",30,[(1,S),(3,pose(x=.01,z=-.17,hip=6,lean=10,ar=59,er=92,al=56,el=104)),(5,REACH),
              (8,pose(x=.07,z=-.22,hip=1,lean=8,twist=-38,ar=(70,-22,-20),er=100,al=(80,-18,11),el=82)),
              (12,pose(x=-.07,z=-.23,hip=-6,lean=-2,twist=-58,ar=(51,-35,-25),er=106,al=(71,-40,23),el=80)),
              (15,pose(x=.15,z=-.25,hip=14,lean=24,twist=53,ar=(100,38,-27),er=27,al=(75,31,15),el=42)),
              (18,pose(x=.09,z=-.23,hip=10,lean=17,twist=40,ar=69,er=45,al=54,el=52)),
              (23,pose(x=.02,z=-.127,ar=45,er=100)),(30,S)])
A("thrown",30,[(1,S),(5,pose(x=.13,z=-.13,hip=17,lean=23,twist=44,ar=(68,-25,-29),er=15,al=(34,30,36),el=49)),
               (10,pose(z=-.29,hip=51,lean=22,twist=43,ar=(61,-23,-31),er=39,al=(93,24,35),el=62,feet=None,
                        kick={"thigh_R":31,"shin_R":-95,"thigh_L":61,"shin_L":-86})),
               (15,pose(x=-.16,z=-.40,hip=-59,lean=-16,twist=-18,ar=82,er=45,al=63,el=65,feet=None,
                        kick={"thigh_R":21,"shin_R":-63,"thigh_L":30,"shin_L":-52})),
               (19,DOWN),(23,pose(x=-.09,z=-.786,hip=-79,lean=-9,ar=36,er=50,al=8,el=30,feet=None,
                                  kick={"thigh_R":26,"shin_R":-25,"foot_R":-57,"thigh_L":41,"shin_L":-49,"foot_L":-54})),(30,DOWN)])
SALUTE = pose(x=-.015,z=-.038,hip=0,lean=0,twist=0,shoulders=0,head=0,ar=(40,-14,-8),er=(112,17,0),
              al=(43,15,8),el=(108,-15,0),feet=(.035,.10,-.095,.10))
BOW = pose(x=.034,z=-.065,hip=17,lean=13,twist=0,shoulders=0,head=12,ar=(11,-8,-8),er=49,al=(12,7,8),el=48,feet=(.035,.10,-.095,.10))
WIN = pose(x=-.015,z=-.036,hip=0,lean=-2,twist=-7,shoulders=0,head=-5,ar=(14,-7,-11),er=63,
           al=(53,16,13),el=115,feet=(.035,.10,-.095,.10))
A("win",66,[(1,S),(9,pose(x=-.03,z=-.075,ar=37,er=83,al=29,el=86,feet=(.16,.13,-.18,.11))),
            (17,SALUTE),(22,SALUTE),(31,BOW),(38,BOW),(47,SALUTE),(56,WIN),(66,WIN)])
# 每一招的冲量集中在最后两帧前摇到第一帧生效；收招先回卷再归架。
JAB_LOAD = pose(x=-.047,z=-.113,hip=-2,lean=4,twist=-24,ar=(31,-10,-13),er=117,al=(40,7,14),el=105)
JAB_HIT = pose(x=.077,z=-.121,hip=4,lean=9,shoulders=6,twist=13,ar=(92,-11,-7),er=12,al=(17,9,12),el=118)
A("move_5L",31,[(1,S),(5,B),(11,JAB_LOAD),
                (12,pose(x=.031,z=-.115,hip=3,lean=7,twist=-5,ar=(57,-7,-9),er=55,al=24,el=111)),
                (13,JAB_HIT),(15,pose(x=.086,z=-.126,hip=4,lean=9,twist=16,ar=(93,-10,-7),er=15,al=21,el=112)),
                (18,pose(x=.035,z=-.114,twist=4,ar=64,er=64,al=24,el=110)),(23,B),(31,S)],active=(13,15))

CROSS_LOAD = pose(x=-.116,z=-.167,hip=-6,lean=-3,shoulders=4,twist=-49,ar=(-29,-12,-18),er=116,
                  al=(68,12,22),el=93,feet=(.32,.10,-.33,.10))
CROSS_HIT = pose(x=.155,z=-.167,hip=9,lean=16,shoulders=6,twist=37,ar=(89,0,-10),er=6,
                 al=(-12,16,21),el=113,feet=(.32,.10,-.33,.135,0,18))
A("move_5H",45,[(1,S),(5,B),(10,pose(x=-.08,z=-.13,hip=-5,lean=1,twist=-30,ar=-8,er=113,al=63,el=98,
                                   feet=(.32,.10,-.33,.10))),
                (15,CROSS_LOAD),(16,pose(x=.028,z=-.195,hip=5,lean=13,twist=-7,ar=(38,-4,-13),er=49,al=24,el=110,
                                         feet=(.32,.10,-.33,.116))),
                (17,CROSS_HIT),(20,pose(x=.167,z=-.185,hip=10,lean=17,twist=41,ar=(91,0,-9),er=11,al=-10,el=114,
                                       feet=(.32,.10,-.33,.13))),
                (23,pose(x=.106,z=-.184,hip=6,lean=12,twist=25,ar=50,er=67,al=12,el=109,
                         feet=(.33,.10,-.30,.13))),(29,B),(36,pose(x=-.028,z=-.10,ar=47,er=99)),(45,S)],active=(17,20))

LOW_LOAD = pose(x=-.147,z=-.297,hip=-3,lean=11,twist=-27,ar=38,er=102,al=92,el=110,feet=(.035,.29,-.34,.10))
LOW_HIT = pose(x=-.034,z=-.322,hip=-4,lean=13,twist=16,ar=(25,-10,-22),er=87,al=(56,10,26),el=109,
               feet=(.593,.132,-.34,.10,25,0))
A("move_2L",35,[(1,pose(z=-.24,lean=11,ar=44,er=97)),(4,C),(10,LOW_LOAD),
                (12,pose(x=-.09,z=-.326,hip=-3,twist=-15,lean=12,feet=(.23,.225,-.34,.10))),
                (13,LOW_HIT),(15,pose(x=-.01,z=-.327,hip=-3,lean=16,twist=22,ar=29,er=88,al=53,el=109,
                                     feet=(.57,.125,-.34,.10,20,0))),
                (18,pose(x=-.088,z=-.33,lean=12,twist=-7,feet=(.26,.24,-.34,.10))),(23,C),
                (30,pose(z=-.24,lean=9)),(35,S)],active=(13,15))

AIR_LOAD = pose(x=-.074,z=-.130,hip=-11,lean=5,twist=-38,ar=(45,-12,-24),er=118,al=(75,10,25),el=89,
                feet=None,kick={"thigh_R":105,"shin_R":-114,"foot_R":-41,"thigh_L":22,"shin_L":-77,"foot_L":-42})
AIR_HIT = pose(x=.086,z=-.105,hip=10,lean=5,twist=32,ar=(34,-21,-40),er=42,al=(33,25,40),el=87,
               feet=None,kick={"thigh_R":83,"shin_R":-9,"foot_R":-43,"thigh_L":16,"shin_L":-67,"foot_L":27})
A("move_j.H",41,[(1,TUCK),(5,pose(x=-.042,z=-.14,twist=-23,feet=None,
                                kick={"thigh_R":90,"shin_R":-109,"foot_R":-35,"thigh_L":31,"shin_L":-65})),
                 (10,AIR_LOAD),(13,pose(x=.012,z=-.113,hip=4,twist=-7,ar=40,er=70,al=49,el=97,feet=None,
                                       kick={"thigh_R":100,"shin_R":-50,"foot_R":-33,"thigh_L":24,"shin_L":-73,"foot_L":19})),
                 (14,AIR_HIT),(17,pose(x=.10,z=-.12,hip=11,lean=8,twist=36,ar=30,er=53,al=27,el=84,feet=None,
                                      kick={"thigh_R":76,"shin_R":-7,"foot_R":-38,"thigh_L":19,"shin_L":-58,"foot_L":17})),
                 (20,pose(x=.045,z=-.15,hip=7,twist=19,ar=41,er=89,al=41,el=91,feet=None,
                          kick={"thigh_R":79,"shin_R":-64,"foot_R":-12,"thigh_L":30,"shin_L":-60})),
                 (26,TUCK),(34,pose(z=-.11,hip=5,lean=12,feet=(.32,.16,-.23,.20))),(41,S)],active=(14,18))

RUSH_LOAD = pose(x=-.145,z=-.199,hip=-7,lean=6,twist=43,ar=(72,-13,-20),er=94,al=(-34,9,24),el=120,
                 feet=(.22,.10,-.37,.10))
RUSH_HIT = pose(x=.178,z=-.171,hip=12,lean=18,shoulders=8,twist=-37,ar=(-17,-10,-19),er=119,
                al=(91,0,9),el=7,feet=(.44,.10,-.32,.13,0,19))
A("move_5SP",51,[(1,S),(5,pose(x=-.04,z=-.16,hip=4,lean=11,twist=14,ar=61,er=102,al=7,el=103,
                               feet=(.23,.10,-.37,.10))),
                 (10,RUSH_LOAD),(13,pose(x=-.04,z=-.148,hip=9,lean=18,twist=44,ar=70,er=96,al=-23,el=120,
                                          feet=(.20,.19,-.34,.10))),
                 (16,pose(x=.048,z=-.166,hip=15,lean=18,twist=26,ar=51,er=105,al=8,el=105,
                           feet=(.32,.23,-.33,.112))),
                 (17,pose(x=.105,z=-.155,hip=15,lean=19,twist=-6,ar=21,er=111,al=44,el=58,
                           feet=(.39,.15,-.34,.113))),
                 (18,RUSH_HIT),(21,pose(x=.19,z=-.184,hip=14,lean=19,twist=-42,ar=-17,er=115,al=58,el=11,
                                       feet=(.44,.10,-.32,.135,0,17))),
                 (25,pose(x=.12,z=-.197,hip=10,lean=13,twist=-30,ar=5,er=112,al=55,el=66,feet=(.40,.10,-.26,.14))),
                 (30,pose(x=.085,z=-.165,hip=5,lean=10,twist=-21,ar=40,er=103,al=46,el=93,feet=(.35,.10,-.15,.20))),
                 (38,B),(45,pose(x=-.018,z=-.10,ar=49,er=104)),(51,S)],active=(18,21))

SWEEP_LOAD = pose(x=-.143,z=-.378,hip=-4,lean=19,twist=-49,ar=(41,-17,-38),er=64,al=(76,-14,27),el=55,
                  feet=None,kick={"thigh_R":(51,-29,-33),"shin_R":-111,"foot_R":-55})
legs(SWEEP_LOAD, .02,.37,-.332,.10)
SWEEP_LOAD["thigh_R"] = rotation((51,-29,-33))
SWEEP_LOAD["shin_R"] = rotation(-111)
SWEEP_LOAD["foot_R"] = rotation(-55)
SWEEP_HIT = rotate_leg(pose(x=-.025,z=-.365,hip=-8,lean=4,shoulders=3,twist=48,ar=(-21,-40,-49),er=41,al=(57,27,24),el=104,
                 feet=(.706,.125,-.23,.10,18,0)), "R", -7, 12)
A("move_6SP",56,[(1,S),(5,pose(x=-.06,z=-.23,hip=-2,lean=14,twist=-12,ar=41,er=76,al=64,el=78)),
                 (11,pose(x=-.106,z=-.38,hip=-1,lean=20,twist=-32,ar=(45,-23,-36),er=68,al=(65,-8,27),el=65,
                          feet=(-.24,.14,-.34,.10))),(16,SWEEP_LOAD),
                 (18,rotate_leg(pose(x=-.096,z=-.394,hip=-7,lean=20,twist=-23,ar=(36,-14,-43),er=47,al=(62,8,31),el=70,
                           feet=(.22,.20,-.34,.10)), "R", -36, 20)),
                 (19,rotate_leg(pose(x=-.053,z=-.412,hip=-8,lean=19,twist=16,ar=(22,-22,-42),er=49,al=(51,24,35),el=81,
                           feet=(.53,.15,-.34,.10,23,0)), "R", -21, 14)),(20,SWEEP_HIT),
                 (23,rotate_leg(pose(x=.012,z=-.378,hip=-8,lean=8,twist=56,ar=(-25,-44,-46),er=45,al=(54,31,29),el=105,
                          feet=(.72,.12,-.23,.10,19,0)), "R", 8, 14)),
                 (26,rotate_leg(pose(x=-.056,z=-.427,hip=-6,lean=21,twist=30,ar=23,er=73,al=56,el=99,
                          feet=(.46,.20,-.34,.10)), "R", 14, 8)),
                 (31,pose(x=-.09,z=-.408,hip=-3,lean=21,twist=-8,ar=40,er=96,al=60,el=80,
                          feet=(.12,.24,-.34,.10))),(39,C),(46,B),(56,S)],active=(20,24))

RISE_LOAD = pose(x=-.092,z=-.287,hip=8,lean=17,shoulders=4,twist=-37,ar=(-19,-11,-16),er=122,
                 al=(68,15,18),el=94,feet=(.30,.10,-.30,.10))
RISE_HIT = pose(x=.069,z=-.037,hip=7,lean=-9,shoulders=-5,twist=26,ar=(120,2,-9),er=32,
                al=(14,9,14),el=108,feet=None,
                kick={"thigh_R":43,"shin_R":-72,"foot_R":-38,"thigh_L":-4,"shin_L":-43,"foot_L":-29})
A("move_2SP",48,[(1,S),(4,pose(x=-.038,z=-.205,hip=5,lean=12,twist=-24,ar=22,er=109,al=50,el=95)),
                 (10,RISE_LOAD),(12,pose(x=-.024,z=-.224,hip=9,lean=10,twist=-19,ar=34,er=106,al=52,el=96)),
                 (13,pose(x=.035,z=-.138,hip=8,lean=3,twist=8,ar=80,er=76,al=37,el=98)),(14,RISE_HIT),
                 (17,pose(x=.09,z=-.032,hip=5,lean=-12,shoulders=-7,twist=32,ar=(132,1,-9),er=25,al=20,el=100,
                          feet=None,kick={"thigh_R":45,"shin_R":-76,"foot_R":-39,"thigh_L":6,"shin_L":-49,"foot_L":-22})),
                 (21,pose(x=.058,z=-.09,hip=2,lean=-4,twist=26,ar=112,er=65,al=31,el=90,feet=None,
                          kick={"thigh_R":36,"shin_R":-59,"foot_R":-26,"thigh_L":19,"shin_L":-43})),
                 (26,pose(x=.044,z=-.128,hip=3,lean=3,twist=11,ar=80,er=98,al=32,el=103,feet=(.32,.18,-.22,.13))),
                 (33,pose(x=.027,z=-.234,hip=9,lean=15,twist=-12,ar=62,er=92,al=33,el=106)),(40,B),(48,S)],active=(14,18))

SUPER_LOAD = pose(x=-.14,z=-.247,hip=-8,lean=0,shoulders=0,twist=-45,ar=(-39,-12,-28),er=109,
                  al=(-11,12,22),el=111,feet=(.36,.10,-.36,.10))
SUPER_HIT = pose(x=.197,z=-.238,hip=14,lean=21,shoulders=-6,head=-8,twist=5,ar=(97,-5,-15),er=7,
                 al=(81,3,16),el=9,feet=(.46,.10,-.35,.12,0,11))
A("move_super",65,[(1,S),(5,pose(x=-.051,z=-.145,hip=-4,lean=2,twist=19,ar=(57,-23,-25),er=98,al=(73,24,32),el=98,
                                  feet=(.31,.10,-.35,.10))),
                   (10,pose(x=-.086,z=-.191,hip=2,lean=7,twist=28,ar=(77,-22,-31),er=22,al=(46,10,23),el=99,
                            feet=(.35,.10,-.35,.10))),
                   (16,SUPER_LOAD),(20,pose(x=-.153,z=-.273,hip=-5,lean=5,twist=-40,ar=(-26,-13,-26),er=118,
                                           al=(-23,13,23),el=112,feet=(.36,.10,-.37,.10))),
                   (21,pose(x=-.092,z=-.246,hip=4,lean=10,twist=-28,ar=(-14,-13,-25),er=107,
                            al=(-8,12,21),el=103,feet=(.40,.12,-.37,.10))),
                   (22,pose(x=.054,z=-.207,hip=11,lean=17,twist=-10,ar=(32,-8,-20),er=61,
                            al=(24,8,23),el=70,feet=(.46,.14,-.35,.106))),
                   (23,SUPER_HIT),(25,pose(x=.206,z=-.248,hip=15,lean=22,shoulders=-5,twist=10,
                                           ar=(97,-5,-16),er=10,al=(82,4,17),el=16,feet=(.46,.10,-.35,.12))),
                   (28,pose(x=.192,z=-.264,hip=12,lean=20,shoulders=-4,twist=14,ar=81,er=22,al=81,el=33,
                            feet=(.46,.10,-.35,.11))),
                   (33,pose(x=.134,z=-.238,hip=7,lean=14,twist=14,ar=49,er=71,al=47,el=73,feet=(.41,.10,-.35,.10))),
                   (40,pose(x=.065,z=-.191,hip=4,lean=10,twist=0,ar=45,er=98,al=45,el=101,feet=(.34,.10,-.27,.19))),
                   (48,B),(56,pose(x=-.015,z=-.107,ar=44,er=106)),(65,S)],active=(23,28))
