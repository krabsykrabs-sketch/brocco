/**
 * Exercise registry: the list of exercises Brocco knows how to SHOW.
 *
 * Everything about an exercise hangs off its slug: the animated figure
 * (src/lib/exercise-figures), the how-to text (src/lib/exercise-guide) and,
 * for the handful of poses the figure rig can't draw clearly, a still diagram
 * in public/exercise-art/. Entries are keyed by EXERCISE, not by workout —
 * "Plank" appears in a dozen sessions and is drawn once.
 *
 * The `prompt` is the pose in words. It is the brief for whoever draws the
 * figure, and the text handed to the image model for a still
 * (scripts/gen-exercise-art.ts). Nothing is generated at runtime.
 */

export interface ExerciseArt {
  /** Filename stem and lookup key. */
  slug: string;
  /** The canonical exercise name Brocco should prefer when writing workouts. */
  label: string;
  /** Kit the exercise can't be done without. Brocco only offers it to athletes who have it. */
  equipment?: ExerciseKit;
  /** Pose description handed to the image model. One position, no ambiguity. */
  prompt: string;
  /**
   * Extra perspectives for poses one drawing can't carry (a figure-four from
   * the side hides which leg crosses which). Rendered next to the primary
   * picture. File: `<slug>--<key>.png`, promoted like any other diagram.
   */
  views?: Array<{ key: ArtViewKey; prompt: string }>;
}

export type ExerciseKit = "trx" | "long-band" | "kettlebell";

export type ArtViewKey = "top" | "front" | "side" | "back";

/**
 * Left/right are the same picture; anything else in parentheses is a real
 * variant ("calf raises (bent knee)") and stays part of the slug.
 */
const SIDE_WORDS = /\b(?:left|right|links|rechts|izquierda|derecha|izquierdo|derecho)\b/g;

export function exerciseSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[àáâä]/g, "a").replace(/[èéêë]/g, "e").replace(/[ìíîï]/g, "i")
    .replace(/[òóôö]/g, "o").replace(/[ùúûü]/g, "u").replace(/ñ/g, "n").replace(/ß/g, "ss")
    .replace(/['’‘`]/g, "") // "Child's pose" is childs-pose, not child-s-pose
    .replace(SIDE_WORDS, " ")
    .replace(/[—–-]/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, "-");
}

export const EXERCISE_ART: ExerciseArt[] = [
  { slug: "plank", label: "Plank", prompt: "holding a forearm plank, side view: body in one straight line from head to heels, forearms flat on the ground, elbows under shoulders, toes on the ground" },
  { slug: "side-plank", label: "Side plank", prompt: "holding a side plank, facing the viewer: body straight and angled, supported on one forearm on the ground, hips lifted high, feet stacked" },
  { slug: "hollow-body-hold", label: "Hollow body hold", prompt: "lying face up in a hollow body hold, side view: lower back pressed to the floor, arms extended straight overhead, legs straight and lifted just off the floor" },
  { slug: "dead-bug", label: "Dead bug", prompt: "lying flat on the back, side view: one arm reaching straight back overhead close to the floor while the OPPOSITE leg is extended straight out just above the floor, and at the same time the other arm points straight up at the ceiling and the other knee is bent ninety degrees directly above the hip",
    views: [{ key: "top", prompt: "lying face up seen from directly above: one arm extended straight overhead along the floor and the OPPOSITE leg extended straight out along the floor, while the other arm points straight up toward the viewer and the other knee is bent above the hip" }] },
  { slug: "glute-bridge", label: "Glute bridge", prompt: "lying face up in a glute bridge, side view: knees bent with feet flat on the floor, hips lifted so the body makes a straight line from knees to shoulders, arms flat at the sides" },
  { slug: "single-leg-glute-bridge", label: "Single-leg glute bridge", prompt: "lying face up in a single leg glute bridge, side view: one foot flat on the floor with hips lifted, the other leg extended straight out in the air" },
  { slug: "superman-hold", label: "Superman hold", prompt: "lying face down in a superman hold, side view: arms extended forward and legs extended back, both lifted off the floor, chest raised" },
  { slug: "clamshells", label: "Clamshells", prompt: "lying on one side on the floor facing the viewer, head resting on the lower arm: both knees bent about ninety degrees in front of the body and both feet pressed together, the TOP knee lifted high and open like an opening book while the two feet stay touching each other, the bottom leg flat on the floor, so the two legs form a clear diamond shape",
    views: [{ key: "top", prompt: "lying on one side seen from directly above: hips and knees bent with the feet together, the top knee lifted open away from the bottom knee like an opening shell while the feet stay touching, the lower arm folded under the head" }] },
  { slug: "fire-hydrants", label: "Fire hydrants", prompt: "on hands and knees seen from directly behind: both hands and one knee on the floor, the other leg lifted straight out SIDEWAYS to hip height with that knee still bent ninety degrees, like a dog at a fire hydrant, back flat and level" },
  { slug: "squats", label: "Squats", prompt: "at the bottom of a bodyweight squat, side view: hips pushed back and down, thighs near parallel to the floor, chest up, arms reaching forward for balance, feet flat" },
  { slug: "reverse-lunges", label: "Reverse lunges", prompt: "in the bottom of a reverse lunge, side view: one leg stepped back with the knee low toward the floor, front knee bent over the front foot, torso upright" },
  { slug: "lateral-lunges", label: "Lateral lunges", prompt: "in a lateral side lunge, facing the viewer: one leg bent deeply out to the side with the hip pushed back, the other leg straight, torso leaning slightly forward" },
  { slug: "calf-raises-straight-knee", label: "Calf raises (straight knee)", prompt: "at the top of a calf raise, full body side view: standing tall with both legs completely straight, risen high on the balls of both feet with the heels lifted far off the floor and a clear visible gap under the heels, fingertips of one hand touching a vertical wall in front for balance" },
  { slug: "calf-raises-bent-knee", label: "Calf raises (bent knee)", prompt: "at the top of a bent knee calf raise, full body side view: both knees clearly bent in a quarter squat AND both heels lifted high off the floor with a clear visible gap under the heels, balancing on the balls of the feet, torso upright, fingertips of one hand touching a vertical wall in front for balance" },
  { slug: "single-leg-balance-write-the-alphabet", label: "Single-leg balance — write the alphabet", prompt: "balancing on one straight leg, facing the viewer: the other foot lifted off the ground in front, arms held out to the sides for balance, body upright" },
  { slug: "push-ups", label: "Push-ups", prompt: "at the bottom of a push up, side view: body in one straight line from head to heels, elbows bent, chest close to the floor, hands under the shoulders" },
  { slug: "pike-push-ups", label: "Pike push-ups", prompt: "in a pike push up position, side view: hips high in an inverted V shape, hands and feet on the floor, head lowered between the arms, elbows bent" },
  { slug: "scapular-push-ups", label: "Scapular push-ups", prompt: "in a high plank on straight arms, side view: body straight from head to heels, arms completely locked out, shoulder blades squeezed together" },
  { slug: "plank-shoulder-taps", label: "Plank shoulder taps", prompt: "in a high plank on straight arms with one hand lifted to tap the opposite shoulder, side view: hips level, body straight, three points of contact on the floor" },
  { slug: "tricep-dips-chair", label: "Tricep dips (chair)", prompt: "performing a tricep dip off the edge of a simple chair, side view: hands gripping the chair edge behind the body, elbows bent, hips lowered in front of the chair, legs extended forward with heels on the floor" },
  { slug: "reverse-wrist-curls", label: "Reverse wrist curls", prompt: "seated on a chair performing a reverse wrist curl, side view of the whole seated person leaning slightly forward: one forearm resting along the top of the thigh with the wrist just past the knee, the palm facing DOWN holding a small dumbbell, the back of the hand lifted UP at the wrist" },
  { slug: "wall-slides", label: "Wall slides", prompt: "performing a wall slide, front view: standing with the back against a wall that is drawn as a large plain rectangle outline behind the figure, both upper arms out to the sides at shoulder height with the elbows bent ninety degrees and the forearms pointing straight up like a goalpost, the backs of the hands touching the wall" },
  { slug: "ytw-raises", label: "YTW raises", prompt: "lying face down on the floor seen from directly above looking straight down: legs straight and together, the chest slightly lifted, both arms stretched overhead and apart so the arms and body make a clear letter Y, thumbs pointing up" },
  { slug: "hang", label: "Hangboard hang", prompt: "hanging from a small wall mounted training board by the fingertips, facing the viewer: arms overhead and nearly straight with a slight bend, shoulders engaged and pulled down, legs hanging with knees slightly bent" },

  // --- Beyond the presets: what Brocco commonly prescribes ---
  { slug: "bird-dog", label: "Bird dog", prompt: "on hands and knees with one arm extended straight forward and the opposite leg extended straight back, side view: back flat and level, the extended arm and leg parallel to the floor" },
  { slug: "bicycle-crunches", label: "Bicycle crunches", prompt: "lying face up doing a bicycle crunch, side view: shoulders lifted off the floor with hands behind the head, one knee drawn in toward the chest while the opposite leg extends straight out low, torso twisted so the elbow approaches the raised knee" },
  { slug: "mountain-climbers", label: "Mountain climbers", prompt: "doing a mountain climber, side view: a high plank on straight arms with the hands under the shoulders, the body in one straight line from the head to the heel of the back leg which is fully extended with its toes on the floor, the other knee pulled far forward under the chest with that foot off the floor" },
  { slug: "russian-twists", label: "Russian twists", prompt: "seated on the floor doing a russian twist, front view: torso leaned back at an angle, knees bent with the feet slightly off the floor, both hands clasped together and rotated to one side of the body" },
  { slug: "leg-raises", label: "Leg raises", prompt: "lying flat on the back doing a straight leg raise, side view: both legs straight and together lifted to about forty five degrees off the floor, arms flat by the sides, lower back pressed down" },
  { slug: "reverse-crunch", label: "Reverse crunch", prompt: "lying flat on the back doing a reverse crunch, side view: knees bent and drawn in above the chest with the hips curled up off the floor, arms flat by the sides" },
  { slug: "forward-lunges", label: "Forward lunges", prompt: "in the bottom of a forward lunge, side view: one leg stepped forward with the knee bent directly over the ankle, the back knee lowered toward the floor, torso tall and upright" },
  { slug: "bulgarian-split-squat", label: "Bulgarian split squat", prompt: "in a bulgarian split squat, side view: the back foot raised behind on a low bench, the front leg bent deeply with the knee over the ankle, torso upright" },
  { slug: "step-ups", label: "Step-ups", prompt: "stepping up onto a low sturdy box, side view: one foot planted flat on top of the box with that knee bent, the other leg still down on the floor behind, torso upright" },
  { slug: "single-leg-deadlift", label: "Single-leg deadlift", prompt: "in a single leg deadlift, side view: balancing on one straight leg with the torso hinged forward parallel to the floor, the other leg extended straight back in line with the torso, both arms hanging straight down" },
  { slug: "wall-sit", label: "Wall sit", prompt: "holding a wall sit, side view: back flat against a vertical wall, knees bent at ninety degrees with the thighs parallel to the floor, feet flat, arms resting at the sides" },
  { slug: "jump-squats", label: "Jump squats", prompt: "airborne in mid jump during a jump squat, side view: both feet HIGH above the ground with a large obvious empty gap between the feet and the ground line drawn well below them, legs straight and extended with toes pointing down, arms swung upward" },
  { slug: "skater-jumps", label: "Skater jumps", prompt: "landing a lateral skater jump, front view: landing on one bent leg with the other leg swept behind and across the body, torso leaned slightly forward, arms swung across" },
  { slug: "nordic-hamstring-curl", label: "Nordic hamstring curl", prompt: "in the middle of a nordic hamstring curl, side view: kneeling on both knees with the lower legs flat on the floor behind and the ankles hooked under a low heavy bar, the whole body from knees to head held rigid in ONE STRAIGHT LINE leaning forward at about forty five degrees, the hips NOT bent, both hands held in front of the chest ready to catch the floor" },
  { slug: "single-leg-calf-raise", label: "Single-leg calf raise", prompt: "at the top of a single leg calf raise, full body side view: standing tall on ONE straight leg risen high on the ball of that foot with the heel lifted far off the floor, the other foot hooked up behind the standing calf, fingertips of one hand touching a vertical wall in front for balance" },
  { slug: "donkey-kicks", label: "Donkey kicks", prompt: "on hands and knees doing a donkey kick, side view: back flat, one leg lifted behind with the knee bent ninety degrees and the sole of the foot pressing up toward the ceiling" },
  { slug: "high-knees", label: "High knees", prompt: "running in place with high knees, side view: one knee driven up to hip height with the thigh parallel to the floor, standing on the ball of the opposite foot, arms bent and swinging" },
  { slug: "butt-kicks", label: "Butt kicks", prompt: "running in place doing butt kicks, side view: one heel kicked up toward the buttock with that knee pointing down, standing on the ball of the opposite foot, arms bent" },
  { slug: "a-skips", label: "A-skips", prompt: "performing an A skip drill mid skip, side view: one knee driven up high with the ankle flexed, the opposite arm forward, balanced on the ball of the supporting foot" },
  { slug: "leg-swings", label: "Leg swings", prompt: "standing beside a wall doing a forward leg swing, side view: one hand on the wall for balance, standing on one straight leg while the other leg swings forward straight and high" },
  { slug: "pull-ups", label: "Pull-ups", prompt: "at the top of a pull up, front view: both hands gripping a horizontal bar, the chin clearly ABOVE the bar, elbows bent and pulled down beside the ribs, legs straight and together with the feet hanging FAR above the floor, a large obvious empty gap between the feet and the thin ground line below" },
  { slug: "inverted-rows", label: "Inverted rows", prompt: "performing an inverted row under a low horizontal bar, side view: body straight and angled with the heels on the floor, hands gripping the bar overhead, elbows bent pulling the chest up to the bar" },
  { slug: "band-pull-aparts", label: "Band pull-aparts", prompt: "at the end of a band pull apart, front view: standing tall with both arms straight and spread wide out to the sides at shoulder height like the letter T, a long elastic band stretched in one straight line across the chest from one hand to the other" },
  { slug: "shoulder-external-rotation", label: "Shoulder external rotation", prompt: "at the end of a banded shoulder external rotation, front view: standing tall with both elbows bent ninety degrees and pinned against the sides of the waist, both forearms swung OUTWARD to the left and to the right like opening double doors, a short elastic band stretched taut in a straight line between the two hands" },
  { slug: "finger-extensions", label: "Finger extensions", prompt: "a close cropped view of one hand only performing a finger extension exercise: fingers and thumb spread wide open against an elastic band looped around them" },
  { slug: "wrist-curls", label: "Wrist curls", prompt: "seated on a chair performing a wrist curl, side view of the whole seated person leaning slightly forward: one forearm resting along the top of the thigh with the wrist just past the knee, the palm facing UP holding a small dumbbell, the hand curled UP at the wrist so the knuckles point to the ceiling" },
  { slug: "hip-flexor-stretch", label: "Hip flexor stretch", prompt: "holding a kneeling hip flexor stretch, side view: one knee down on the floor with that hip pushed forward, the other foot flat in front with the knee bent, torso tall and upright" },
  { slug: "pigeon-stretch", label: "Pigeon stretch", prompt: "holding a pigeon stretch on the floor, side view: the front leg bent and turned out with the shin across the floor, the back leg extended straight behind, torso upright over the front leg" },
  { slug: "downward-dog", label: "Downward dog", prompt: "holding a downward dog, side view: hands and feet on the floor with the hips lifted high forming an inverted V, arms and legs straight, head hanging between the arms" },
  { slug: "childs-pose", label: "Child's pose", prompt: "resting in child's pose, side view: kneeling with the hips sitting back on the heels, torso folded forward over the thighs, both arms extended forward flat on the floor" },
  { slug: "cat-cow", label: "Cat-cow", prompt: "on hands and knees in the cat position of a cat cow stretch, side view: the back rounded upward toward the ceiling, head tucked down, arms and thighs vertical" },
  { slug: "hamstring-stretch", label: "Hamstring stretch", prompt: "holding a seated hamstring stretch, side view: seated on the floor with one leg straight out in front, the other leg bent with the sole of that foot resting against the inner thigh of the straight leg and its knee dropped out to the side on the floor, the torso hinged forward with a long flat back, both hands reaching to the foot of the straight leg" },
  { slug: "calf-stretch-wall", label: "Calf stretch (wall)", prompt: "holding a standing calf stretch against a wall, side view: both hands on the wall, one leg extended straight back with the heel pressed flat on the floor, the front knee bent" },
  { slug: "thoracic-rotation", label: "Thoracic rotation", prompt: "at the open end of an open book thoracic rotation, seen from directly above looking straight down: lying on one side with both knees bent at ninety degrees and stacked together in front of the body, the bottom arm stretched straight out in front on the floor, the top arm opened all the way over to the opposite side so the two arms make one wide straight line, the chest turned up toward the viewer" },
  // --- Second expansion: power, climbing strength, mobility, warm-up ---
  { slug: "side-plank-hip-dips", label: "Side plank hip dips", prompt: "in a side plank lowering the hip toward the floor, front view: supported on one forearm with the body angled, feet stacked, the hips dropped low in the bottom of the dip" },
  { slug: "pallof-press", label: "Pallof press", prompt: "standing performing a pallof press, front view: feet apart in a stable stance, both hands pressed straight out from the chest holding a stretched elastic band that runs off to one side" },
  { slug: "copenhagen-plank", label: "Copenhagen plank", prompt: "holding a copenhagen plank, front view: a side plank supported on one forearm on the floor, the inner ankle of the TOP leg resting on top of a low bench, the BOTTOM leg hanging free in the air underneath the bench touching nothing, the body in one straight line with the hips lifted high, the free hand on the hip" },
  { slug: "v-ups", label: "V-ups", prompt: "at the top of a V-up, side view: balanced on the seat with straight legs lifted high and the straight torso lifted to meet them, hands reaching toward the feet, the body forming a sharp V" },
  { slug: "flutter-kicks", label: "Flutter kicks", prompt: "lying flat on the back doing flutter kicks, side view: both legs straight and just off the floor with one leg slightly higher than the other, hands tucked under the hips, shoulders down" },
  { slug: "plank-up-downs", label: "Plank up-downs", prompt: "mid transition between a forearm plank and a high plank, side view: one arm straight with the hand planted and the other still on its forearm, body held in one straight line from head to heels" },
  { slug: "hollow-rocks", label: "Hollow rocks", prompt: "rocking in the hollow body position, side view: lower back pressed down, arms extended straight overhead, straight legs lifted off the floor, the whole body curved like a shallow banana" },
  { slug: "box-jumps", label: "Box jumps", prompt: "landing softly on top of a low sturdy box, side view: both feet planted on the box with knees bent absorbing the landing, torso leaning slightly forward, arms swept back" },
  { slug: "pistol-squat", label: "Pistol squat", prompt: "at the bottom of a pistol squat, side view: balanced deep on one bent leg with that heel flat, the other leg extended straight out in front parallel to the floor, both arms reaching forward" },
  { slug: "lateral-band-walks", label: "Lateral band walks", prompt: "stepping sideways in a half squat with an elastic band around both ankles, front view: knees bent and pushed apart against the band tension, feet wide, torso upright" },
  { slug: "hip-thrust", label: "Hip thrust", prompt: "at the top of a hip thrust, side view: FACE UP with the belly toward the ceiling, the shoulder blades resting on the edge of a low bench behind the body, the head above the bench, knees bent ninety degrees with both feet flat on the floor, hips lifted high so the torso and thighs form one flat horizontal table from shoulders to knees" },
  { slug: "good-mornings", label: "Good mornings", prompt: "at the bottom of a good morning, side view: standing with a slight bend in the knees, hips pushed back and the flat back hinged forward to near parallel with the floor, hands at the head" },
  { slug: "split-squat", label: "Split squat", prompt: "in the bottom of a static split squat, side view: feet in a long split stance both flat on the floor, back knee lowered close to the ground, front knee bent over the ankle, torso upright" },
  { slug: "broad-jump", label: "Broad jump", prompt: "airborne in a standing broad jump, side view: the body travelling forward with both feet clearly off the ground and a large gap to the ground line below, knees tucked up, both arms swung forward" },
  { slug: "pogo-hops", label: "Pogo hops", prompt: "mid pogo hop, side view: both feet just off the ground with the ankles pointed down, legs almost straight and knees barely bent, body tall and upright, arms at the sides" },
  { slug: "hamstring-slider-curl", label: "Hamstring slider curl", prompt: "at the start of a sliding hamstring curl, side view: lying FACE UP with the head and shoulders on the floor, the hips lifted off the floor in a bridge, both knees bent with both heels resting on small flat discs on the floor close to the buttocks, arms flat on the floor at the sides" },
  { slug: "curtsy-lunge", label: "Curtsy lunge", prompt: "at the bottom of a curtsy lunge, front view: the front leg bent with that foot flat and pointing at the viewer, the other leg crossed BEHIND it and stepped far out past the front foot to the opposite side with that knee bent low close to the floor, hips and chest facing the viewer, hands clasped at the chest" },
  { slug: "b-skips", label: "B-skips", prompt: "mid B-skip drill, side view: one knee driven up high and that lower leg snapping out forward straight ahead, balanced on the ball of the opposite foot, opposite arm driving forward" },
  { slug: "carioca", label: "Carioca", prompt: "mid carioca grapevine drill, front view: travelling sideways with one leg crossing in front of the other, hips rotated, arms out to the sides for balance" },
  { slug: "bounding", label: "Bounding", prompt: "airborne mid bound, side view: an exaggerated long running stride with both feet off the ground and a clear gap to the ground line, front knee driven up high, opposite arm forward" },
  { slug: "inchworm", label: "Inchworm", prompt: "at the start of an inchworm, side view: standing with straight legs and folded forward at the hips, both hands flat on the floor a short step in front of the feet, the hips high in the air" },
  { slug: "lock-off", label: "Lock-off", prompt: "holding a one arm lock-off, front view: one hand gripping a horizontal bar with that arm bent fully and the chin level with the bar, the other arm released and hanging straight down at the side, legs together, the feet hanging FAR above the floor with a large empty gap to the ground line" },
  { slug: "bent-over-rows", label: "Bent-over rows", prompt: "performing a bent over row, side view: knees slightly bent and the flat back hinged forward to about forty five degrees, both elbows pulled back past the ribs holding weights" },
  { slug: "shoulder-press", label: "Shoulder press", prompt: "at the top of a standing shoulder press, front view: feet apart, both arms pressed straight overhead holding weights, body tall with the ribs down" },
  { slug: "farmers-carry", label: "Farmer's carry", prompt: "walking in a farmer's carry, front view: standing tall with a heavy weight hanging at each side in straight arms, shoulders down and back, one foot stepping forward" },
  { slug: "push-up-plus", label: "Push-up plus", prompt: "at the top of a push-up plus, side view: high plank on straight arms with the body in one line, the upper back pushed up and rounded as the shoulder blades spread apart" },
  { slug: "chest-stretch-doorway", label: "Chest stretch (doorway)", prompt: "holding a doorway chest stretch, front view: standing in a door frame with one forearm pressed against the frame at shoulder height, elbow bent ninety degrees, torso rotated away" },
  { slug: "couch-stretch", label: "Couch stretch", prompt: "holding a couch stretch right next to a vertical wall, side view: one knee on the floor at the base of the wall with that shin and foot pointing straight UP flat against the wall behind, the other leg in front with the foot flat on the floor and the knee bent ninety degrees, torso tall and upright, hips pressed forward" },
  { slug: "quad-stretch-standing", label: "Quad stretch (standing)", prompt: "holding a standing quad stretch, side view: balanced on one straight leg while the other heel is pulled up to the buttock by the hand on that side, knees together, body tall" },
  { slug: "butterfly-stretch", label: "Butterfly stretch", prompt: "holding a butterfly stretch, front view: seated on the floor with the soles of both feet pressed together and the knees dropped wide out to the sides, hands holding the feet, back tall" },
  { slug: "seated-spinal-twist", label: "Seated spinal twist", prompt: "holding a seated spinal twist, front view: seated on the floor with one leg crossed over the other and that knee bent up, the torso rotated toward the raised knee with the opposite elbow braced against it" },
  { slug: "worlds-greatest-stretch", label: "World's greatest stretch", prompt: "holding the world's greatest stretch, side view: a deep lunge with the front foot flat and the back leg extended straight behind, one hand on the floor inside the front foot and the other arm reaching up to the ceiling" },
  { slug: "figure-four-stretch", label: "Figure-four stretch", prompt: "holding a figure four glute stretch, side view: lying face up with one ankle crossed over the opposite thigh forming a triangle, both hands pulling the supporting thigh toward the chest" },
  { slug: "standing-forward-fold", label: "Standing forward fold", prompt: "holding a standing forward fold, side view: standing with straight legs and the torso folded all the way forward over them, hands hanging down toward the feet, head relaxed" },
  { slug: "knee-to-wall-ankle", label: "Ankle mobility (knee to wall)", prompt: "performing a knee to wall ankle mobility test, side view: one foot flat on the floor close to a vertical wall with the heel down, that knee driving forward to touch the wall, both hands on the wall" },
  { slug: "foam-roll-quads", label: "Foam roll quads", prompt: "foam rolling the quads, side view: lying face down propped on both forearms with a cylindrical foam roller under the front of one thigh, legs extended behind" },
  { slug: "foam-roll-calves", label: "Foam roll calves", prompt: "foam rolling the calves, side view: seated on the floor with hands planted behind, hips lifted slightly and a cylindrical foam roller under one calf, the other leg crossed on top" },
  { slug: "arm-circles", label: "Arm circles", prompt: "performing large arm circles, front view: standing tall with both arms extended straight out to the sides at shoulder height, palms open" },
  { slug: "hip-circles", label: "Hip circles", prompt: "performing standing hip circles, front view: standing with feet apart and both hands on the hips, the hips pushed out to one side in the middle of a circling motion" },
  { slug: "walking-knee-hugs", label: "Walking knee hugs", prompt: "mid walking knee hug, side view: standing tall on one straight leg while both hands pull the other bent knee up high against the chest" },
  { slug: "torso-twists", label: "Torso twists", prompt: "performing standing torso twists, front view: feet planted apart with the arms bent and held at chest height, the upper body rotated to one side while the hips stay square" },
  { slug: "face-pulls", label: "Face pulls", prompt: "at the end of a band face pull, side view: standing upright facing an elastic band that is anchored at head height at the edge of the picture, both hands pulled back to beside the ears, the elbows high and pointing backward at shoulder height, the band stretched taut horizontally in front of the face" },
  { slug: "scapular-pulls", label: "Scapular pulls", prompt: "at the top of a scapular pull, front view: hanging from a horizontal bar with both arms completely STRAIGHT, the shoulders pulled down far away from the ears so the neck looks long and the chest is lifted, legs straight, the feet hanging FAR above the floor with a large empty gap to the ground line" },
  { slug: "negative-pull-ups", label: "Negative pull-ups", prompt: "halfway down a slow pull up negative, front view: both hands gripping a horizontal bar, elbows bent at ninety degrees with the head just below the bar, legs straight and together, the feet hanging FAR above the floor with a large empty gap to the ground line" },
  { slug: "ninety-ninety-hip-stretch", label: "90/90 hip stretch", prompt: "seated on the floor in the 90/90 hip stretch, seen from the front and slightly above: the torso upright, one leg lying flat on the floor in FRONT of the body bent at a right angle with its shin running sideways across in front of the hips, the other leg lying flat on the floor out to the SIDE bent at a right angle with its shin pointing backward behind the body, both knees resting on the floor, the two legs NOT crossed and NOT touching, making a zigzag pinwheel shape",
    views: [{ key: "front", prompt: "seated in the 90/90 hip stretch seen from the front at eye level: the front shin lies flat on the floor across the body with the knee bent at a right angle, the rear leg is bent at a right angle with the thigh out to the side and the shin pointing backward, the torso is upright with hands on the floor" }] },
  { slug: "band-inversion", label: "Band inversion", prompt: "close cropped view from directly above of one lower leg and foot, seated with the leg straight: a flat resistance band is looped around the forefoot and anchored far out to the OUTSIDE of the foot, and the foot is turned INWARD so the sole faces the other leg, pulling against the band; a small arrow shows the foot rotating inward",
    views: [{ key: "front", prompt: "close view of one foot from directly in front at floor level: a flat resistance band is looped around the forefoot and pulls out to the OUTSIDE of the foot, and the whole foot is tilted INWARD so the sole faces toward the other leg, a small arrow shows the sole turning inward" }] },
  { slug: "band-eversion", label: "Band eversion", prompt: "close cropped view from directly above of one lower leg and foot, seated with the leg straight: a flat resistance band is looped around the forefoot and anchored far out to the INSIDE across the other leg, and the foot is turned OUTWARD so the sole faces away from the body, pulling against the band; a small arrow shows the foot rotating outward",
    views: [{ key: "front", prompt: "close view of one foot from directly in front at floor level: a flat resistance band is looped around the forefoot and pulls across to the INSIDE toward the other leg, and the whole foot is tilted OUTWARD so the sole faces away from the other leg, a small arrow shows the sole turning outward" }] },
  { slug: "band-dorsiflexion", label: "Band dorsiflexion", prompt: "close cropped side view of one lower leg and foot, seated with the leg straight: a flat resistance band is looped over the top of the forefoot and anchored far in front, and the toes are pulled UP toward the shin against the band; a small arrow shows the foot lifting" },
  { slug: "band-plantarflexion", label: "Band plantarflexion", prompt: "close cropped side view of one lower leg and foot, seated with the leg straight: a flat resistance band is looped under the ball of the foot and held taut by two hands near the knee, and the foot is pointed AWAY like pressing a pedal; a small arrow shows the foot pressing down" },
  { slug: "cat-pose", label: "Cat pose", prompt: "on hands and knees in cat pose, side view: hands under shoulders and knees under hips, back rounded strongly upward toward the ceiling, head dropped down" },
  { slug: "cow-pose", label: "Cow pose", prompt: "on hands and knees in cow pose, side view: hands under shoulders and knees under hips, belly dropped so the back arches downward, chest and head lifted looking forward" },
  { slug: "cobra-pose", label: "Cobra", prompt: "lying face down in cobra pose, side view: hips and legs on the floor, hands under the shoulders, elbows bent, chest lifted off the floor with a gentle back arch" },
  { slug: "upward-dog", label: "Upward dog", prompt: "in upward facing dog, side view: hands on the floor with arms straight, chest lifted high, hips and thighs lifted off the floor, tops of the feet on the floor" },
  { slug: "sphinx-pose", label: "Sphinx", prompt: "lying face down in sphinx pose, side view: forearms flat on the floor with elbows under the shoulders, chest lifted, hips and legs resting on the floor" },
  { slug: "low-lunge", label: "Low lunge", prompt: "in a low lunge, side view: front knee bent over the front foot, back knee resting on the floor with the shin along the floor, torso upright, arms reaching straight up overhead" },
  { slug: "high-lunge", label: "High lunge", prompt: "in a high lunge, side view: front knee bent over the front foot, back leg straight and strong with the heel lifted, torso upright, arms reaching straight up overhead" },
  { slug: "warrior-one", label: "Warrior one", prompt: "in warrior one, seen from a three quarter front view: front knee bent over the ankle, back leg straight with the back foot flat and angled, hips facing forward, arms straight up overhead with palms together" },
  { slug: "warrior-two", label: "Warrior two", prompt: "in warrior two, facing the viewer: legs wide, front knee bent over the ankle, back leg straight with the foot flat, arms extended out to both sides at shoulder height, gaze over the front hand" },
  { slug: "reverse-warrior", label: "Reverse warrior", prompt: "in reverse warrior, facing the viewer: legs wide with the front knee bent, torso leaning back over the straight back leg, front arm reaching up and back overhead, back hand resting on the back leg" },
  { slug: "triangle-pose", label: "Triangle", prompt: "in triangle pose, facing the viewer: both legs straight and wide, torso tilted sideways over the front leg, lower hand resting on the shin, upper arm pointing straight up, gaze up" },
  { slug: "extended-side-angle", label: "Extended side angle", prompt: "in extended side angle pose, facing the viewer: front knee bent deeply, back leg straight, front forearm resting on the front thigh, top arm extended over the ear in one long line from the back foot to the fingertips" },
  { slug: "pigeon-pose", label: "Pigeon", prompt: "in pigeon pose, side view: front leg bent on the floor with the shin angled in front of the hips, back leg extended straight behind along the floor, hips square and low, torso upright with hands on the floor",
    views: [{ key: "top", prompt: "in pigeon pose seen from directly above: the front leg is bent flat on the floor with the shin angled across in front of the hips, the back leg extends straight behind along the floor, the torso is upright with the hands on the floor either side of the front shin" }] },
  { slug: "reclined-figure-four", label: "Reclined figure four", prompt: "lying on the back in a reclined figure four stretch, side view: the head and back flat on the floor, one leg bent with its thigh vertical and its shin horizontal in the air, the other ankle resting across that thigh just below the knee with that knee pointing out toward the viewer, both hands clasped behind the first thigh pulling it toward the chest",
    views: [{ key: "top", prompt: "lying face up seen from directly above: one ankle rests across the opposite thigh just above the knee so the legs make a clear figure four shape, the bottom leg is bent with the foot lifted off the floor, both hands hold behind the bottom thigh" }] },
  { slug: "happy-baby", label: "Happy baby", prompt: "lying face up in happy baby pose, side view: knees drawn toward the armpits, feet in the air with soles facing the ceiling, hands holding the outer edges of the feet",
    views: [{ key: "front", prompt: "in happy baby pose seen from the feet end looking toward the head: lying on the back, knees pulled wide apart toward the armpits, both feet in the air with the soles facing the ceiling, each hand holding the outer edge of the same-side foot" }] },
  { slug: "supine-twist", label: "Supine twist", prompt: "in a supine spinal twist seen from directly above looking straight down: lying flat on the back with both arms stretched straight out to the sides making a T, both knees bent and stacked together dropped over to ONE side resting on the floor, the head turned toward the opposite side",
    views: [{ key: "side", prompt: "in a supine spinal twist seen from the side: lying on the back with the shoulders flat, both knees bent and dropped together to one side onto the floor, the arms extended out on the floor" }] },
  { slug: "seated-forward-fold", label: "Seated forward fold", prompt: "seated on the floor in a forward fold, side view: both legs straight out in front, torso folding forward over the legs, hands reaching toward the feet" },
  { slug: "wide-leg-forward-fold", label: "Wide-leg forward fold", prompt: "in a wide legged standing forward fold, facing the viewer: feet very wide apart, legs straight, torso folded down between the legs, hands flat on the floor, head hanging down" },
  { slug: "half-split", label: "Half split", prompt: "in a half split hamstring stretch, side view: kneeling on one knee with the other leg extended straight in front with the heel on the floor and toes up, hips back over the kneeling leg, torso folding forward over the straight leg, hands on the floor" },
  { slug: "lizard-pose", label: "Lizard", prompt: "in lizard pose seen from the side on the front-foot side: a very deep low lunge where the FRONT foot is planted flat on the floor OUTSIDE the same-side hand, so that both forearms rest flat on the floor INSIDE the front foot with the front knee beside the shoulder, hips sunk low, back leg long behind with the knee lifted and toes tucked" },
  { slug: "garland-pose", label: "Garland (deep squat)", prompt: "in a deep yoga squat, facing the viewer: feet flat and slightly wider than the hips, hips sunk all the way down between the heels, torso upright, palms pressed together at the chest with the elbows pushing the knees apart",
    views: [{ key: "side", prompt: "in a deep yoga squat seen from the side: feet flat on the floor, hips sunk all the way down close to the heels, torso upright, palms together at the chest with the elbows pressing into the inner knees" }] },
  { slug: "thread-the-needle", label: "Thread the needle", prompt: "in thread the needle seen from the front at floor level, the head toward the viewer: kneeling on both knees with the hips high above the knees, one arm threaded sideways under the chest along the floor with that shoulder and that ear resting on the floor, the other hand planted flat on the floor beside the head",
    views: [{ key: "front", prompt: "in thread the needle pose seen from the front: on the knees with one arm threaded sideways under the chest along the floor with the palm up, that shoulder and the side of the head resting on the floor, the other arm reaching up and over the head with the hand on the floor" }] },
  { slug: "puppy-pose", label: "Puppy pose", prompt: "in extended puppy pose, side view: kneeling with the hips stacked directly above the knees, arms stretched far forward along the floor, chest melting toward the floor, forehead on the floor" },
  { slug: "legs-up-the-wall", label: "Legs up the wall", prompt: "lying face up with the legs up a wall, side view: hips close to the wall, both legs resting straight up against the wall, arms relaxed out to the sides on the floor" },
  { slug: "butterfly-pose", label: "Butterfly", prompt: "seated in butterfly pose, facing the viewer: soles of the feet pressed together in front, knees dropped open out to the sides, hands holding the feet, torso upright" },
  { slug: "seated-twist", label: "Seated twist", prompt: "seated in a spinal twist, seen from a three quarter view: one leg straight, the other knee bent with the foot planted outside the straight leg, torso twisted toward the bent knee, opposite elbow hooked outside that knee, other hand on the floor behind",
    views: [{ key: "top", prompt: "seated spinal twist seen from directly above: one leg straight along the floor, the other knee bent with the foot planted on the floor OUTSIDE the straight leg, the torso rotated toward the bent knee with the opposite elbow hooked on the outside of that knee, the other hand on the floor behind the hips" }] },
  { slug: "mountain-pose", label: "Mountain pose", prompt: "standing tall in mountain pose, facing the viewer: feet together, legs straight, arms relaxed at the sides with palms facing forward, shoulders back, chin level" },
  { slug: "chair-pose", label: "Chair pose", prompt: "in chair pose, side view: feet together, knees bent as if sitting into a chair, thighs angled, torso leaning slightly forward, arms straight up overhead" },
  { slug: "tree-pose", label: "Tree pose", prompt: "in tree pose, facing the viewer: standing on one straight leg, the other foot placed against the inner thigh of the standing leg with the knee out to the side, palms together at the chest" },
  { slug: "boat-pose", label: "Boat pose", prompt: "in boat pose, side view: seated balancing on the sit bones, legs lifted straight so the body forms a V, arms extended forward parallel to the floor, chest lifted" },
  { slug: "camel-pose", label: "Camel pose", prompt: "in camel pose, side view: kneeling upright with the shins on the floor, back arched, hands reaching back to hold the heels, chest lifted and open, head gently back" },
  { slug: "locust-pose", label: "Locust pose", prompt: "lying face down in locust pose, side view: arms extended back along the sides, chest, arms and both legs lifted off the floor, gaze slightly forward" },
  { slug: "frog-pose", label: "Frog pose", prompt: "in frog pose seen from the front at floor level, the head toward the viewer: resting on both forearms, both knees spread extremely wide apart to the left and the right so the thighs make one long horizontal line, knees bent ninety degrees, hips low between the knees",
    views: [{ key: "top", prompt: "in frog pose seen from directly above: the knees spread very wide to both sides, shins on the floor angled outward with the feet turned out, the torso flat on the forearms between the knees" }] },
  { slug: "savasana", label: "Savasana (rest)", prompt: "lying flat on the back in savasana, side view: legs straight and slightly apart, arms relaxed at the sides with palms up, eyes closed, completely at rest" },
  { slug: "kneeling-hip-flexor-stretch", label: "Kneeling hip flexor stretch", prompt: "in a kneeling hip flexor stretch, side view: one knee on the floor with the shin behind, front foot flat in front with the knee bent, hips pressed forward, torso upright, hands on the front thigh" },

  // --- Suspension trainer (TRX) ---
  { slug: "trx-rows", label: "TRX rows", equipment: "trx", prompt: "suspension trainer row, side view: leaning back on the heels facing the anchor, body straight, pulling the chest to the hands" },
  { slug: "trx-y-raise", label: "TRX Y raise", equipment: "trx", prompt: "suspension trainer Y raise: leaning back facing the anchor, straight arms raised from chest height to overhead" },
  { slug: "trx-biceps-curl", label: "TRX biceps curl", equipment: "trx", prompt: "suspension trainer biceps curl: leaning back facing the anchor, elbows high, curling the hands to the forehead" },
  { slug: "trx-chest-press", label: "TRX chest press", equipment: "trx", prompt: "suspension trainer chest press: facing away from the anchor, leaning forward on the toes, pressing from chest to straight arms" },
  { slug: "trx-triceps-extension", label: "TRX triceps extension", equipment: "trx", prompt: "suspension trainer triceps extension: facing away, leaning forward, bending only the elbows to bring the hands beside the head" },
  { slug: "trx-fallout", label: "TRX fallout", equipment: "trx", prompt: "suspension trainer fallout: facing away from the anchor, straight arms travelling overhead as the whole body tips forward" },
  { slug: "trx-squats", label: "TRX squats", equipment: "trx", prompt: "suspension trainer assisted squat: facing the anchor holding the handles, squatting to thighs parallel" },
  { slug: "trx-single-leg-squat", label: "TRX single-leg squat", equipment: "trx", prompt: "suspension trainer single-leg squat: facing the anchor, one leg held straight in front while squatting on the other" },
  { slug: "trx-bulgarian-split-squat", label: "TRX Bulgarian split squat", equipment: "trx", prompt: "split squat with the rear foot hanging in a suspension strap behind, front knee bending deeply" },
  { slug: "trx-hamstring-curl", label: "TRX hamstring curl", equipment: "trx", prompt: "lying face up with both heels in suspension straps, hips lifted, curling the heels toward the buttocks" },
  { slug: "trx-plank", label: "TRX plank", equipment: "trx", prompt: "forearm plank with both feet suspended in straps behind" },
  { slug: "trx-pike", label: "TRX pike", equipment: "trx", prompt: "high plank with feet in suspension straps, lifting the hips into an inverted V with straight legs" },
  { slug: "trx-knee-tucks", label: "TRX knee tucks", equipment: "trx", prompt: "high plank with feet in suspension straps, drawing both knees toward the chest" },
  { slug: "trx-mountain-climbers", label: "TRX mountain climbers", equipment: "trx", prompt: "high plank with feet in suspension straps, driving one knee at a time toward the chest" },

  // --- Long resistance bands ---
  { slug: "band-squats", label: "Band squats", equipment: "long-band", prompt: "squat with a long band under the feet and held at the shoulders" },
  { slug: "band-deadlift", label: "Band deadlift", equipment: "long-band", prompt: "deadlift standing on a long band, from hinged to standing tall" },
  { slug: "band-good-mornings", label: "Band good mornings", equipment: "long-band", prompt: "good morning with a long band running from under the feet to behind the neck" },
  { slug: "band-pull-throughs", label: "Band pull-throughs", equipment: "long-band", prompt: "facing away from a low anchor, pulling a long band from between the legs by extending the hips" },
  { slug: "band-glute-kickbacks", label: "Band glute kickbacks", equipment: "long-band", prompt: "standing leaning slightly forward, kicking one straight leg back against a band on the ankle" },
  { slug: "band-seated-rows", label: "Band seated rows", equipment: "long-band", prompt: "seated with straight legs, a long band around the feet, rowing to the ribs" },
  { slug: "band-lat-pulldown", label: "Band lat pulldown", equipment: "long-band", prompt: "half kneeling facing a high anchor, pulling a long band down to the ribs" },
  { slug: "band-chest-press", label: "Band chest press", equipment: "long-band", prompt: "staggered stance facing away from a chest-height anchor, pressing a long band forward" },
  { slug: "band-triceps-pushdown", label: "Band triceps pushdown", equipment: "long-band", prompt: "standing facing a high anchor, elbows at the sides, pushing a long band down" },
  { slug: "band-biceps-curls", label: "Band biceps curls", equipment: "long-band", prompt: "standing on a long band, curling the hands from the thighs to the shoulders" },
  { slug: "band-overhead-press", label: "Band overhead press", equipment: "long-band", prompt: "front view: standing on a long band, pressing from the shoulders to overhead" },
  { slug: "band-lateral-raises", label: "Band lateral raises", equipment: "long-band", prompt: "front view: standing on a long band, raising straight arms out to shoulder height" },
  { slug: "band-wood-chop", label: "Band wood chop", equipment: "long-band", prompt: "front view: pulling a long band from a high anchor on one side down across the body to the opposite hip" },
  { slug: "band-assisted-pull-ups", label: "Band-assisted pull-ups", equipment: "long-band", prompt: "front view: pull-up on a bar with a long band looped from the bar under one foot" },

  // --- Kettlebell ---
  { slug: "kettlebell-swing", label: "Kettlebell swing", equipment: "kettlebell", prompt: "two-hand kettlebell swing: from the backswing between the legs to the bell at chest height" },
  { slug: "kettlebell-deadlift", label: "Kettlebell deadlift", equipment: "kettlebell", prompt: "two-hand kettlebell deadlift from low between the feet to standing tall" },
  { slug: "kettlebell-goblet-squat", label: "Kettlebell goblet squat", equipment: "kettlebell", prompt: "squat holding a kettlebell at the chest with both hands" },
  { slug: "kettlebell-split-squat", label: "Kettlebell split squat", equipment: "kettlebell", prompt: "static split squat holding a kettlebell at the chest" },
  { slug: "kettlebell-single-leg-deadlift", label: "Kettlebell single-leg deadlift", equipment: "kettlebell", prompt: "single-leg deadlift with a kettlebell in one hand, free leg reaching back" },
  { slug: "kettlebell-rows", label: "Kettlebell rows", equipment: "kettlebell", prompt: "one-arm bent-over kettlebell row in a staggered stance" },
  { slug: "kettlebell-press", label: "Kettlebell press", equipment: "kettlebell", prompt: "standing one-arm kettlebell press from the rack position to overhead" },
  { slug: "kettlebell-clean", label: "Kettlebell clean", equipment: "kettlebell", prompt: "one-arm kettlebell clean from the backswing to the rack position at the shoulder" },
  { slug: "kettlebell-snatch", label: "Kettlebell snatch", equipment: "kettlebell", prompt: "one-arm kettlebell snatch from the backswing to locked out overhead" },
  { slug: "kettlebell-floor-press", label: "Kettlebell floor press", equipment: "kettlebell", prompt: "lying face up with knees bent, pressing a kettlebell from the elbow on the floor to a straight arm" },
  { slug: "kettlebell-halo", label: "Kettlebell halo", equipment: "kettlebell", prompt: "standing, circling a kettlebell around the head with both hands" },
  { slug: "kettlebell-windmill", label: "Kettlebell windmill", equipment: "kettlebell", prompt: "front view: one arm locked overhead with a kettlebell while the torso tips sideways and the other hand reaches down the leg" },
  { slug: "kettlebell-sumo-squat", label: "Kettlebell sumo squat", equipment: "kettlebell", prompt: "front view: wide stance squat with a kettlebell held between the legs in straight arms" },
  { slug: "kettlebell-suitcase-carry", label: "Kettlebell suitcase carry", equipment: "kettlebell", prompt: "walking tall with one heavy kettlebell hanging at one side" },
];

/**
 * Two names, one picture. These pairs were drawn twice under different names;
 * the alias keeps old workouts working (their stored `art` key still
 * resolves) while Brocco is only offered the canonical one.
 */
export const SAME_PICTURE: Record<string, string> = {
  "butterfly-stretch": "butterfly-pose",
  "pigeon-stretch": "pigeon-pose",
  "figure-four-stretch": "reclined-figure-four",
  "hip-flexor-stretch": "kneeling-hip-flexor-stretch",
  "seated-spinal-twist": "seated-twist",
};

const BY_SLUG = new Map(EXERCISE_ART.map((e) => [e.slug, e]));

/** Follow a same-picture alias to the entry that owns the drawing. */
function canonical(entry: ExerciseArt): ExerciseArt {
  const target = SAME_PICTURE[entry.slug];
  return (target && BY_SLUG.get(target)) || entry;
}

/**
 * Canonical exercise names, for steering Brocco's create_workout tool.
 * Aliased duplicates are left out so new workouts converge on one name.
 */
export const ILLUSTRATED_LABELS = EXERCISE_ART.filter((e) => !SAME_PICTURE[e.slug]).map((e) => e.label);

const labelsFor = (kit?: ExerciseKit) => EXERCISE_ART.filter((e) => !SAME_PICTURE[e.slug] && e.equipment === kit).map((e) => e.label).join(", ");

/** The same names as a prompt fragment, sorted by the kit they need. */
export const ILLUSTRATED_BY_KIT = [
  labelsFor(),
  `ONLY with a suspension trainer: ${labelsFor("trx")}`,
  `ONLY with long resistance bands (say which strength in the note, e.g. 20 kg, from the ones the athlete has): ${labelsFor("long-band")}`,
  `ONLY with a kettlebell: ${labelsFor("kettlebell")}`,
].join(". ");

/**
 * Names that don't normalise onto a slug by themselves — shorthands and the
 * German/Spanish terms Brocco uses when coaching in those languages.
 * Not exhaustive by design: create_workout also emits an explicit `art` key,
 * and the token-overlap fallback below catches most of the rest.
 */
const ALIASES: Record<string, string> = {
  "hollow-hold": "hollow-body-hold",
  "hollow-body": "hollow-body-hold",
  "hohlkreuz-halten": "hollow-body-hold",
  "unterarmstutz": "plank",
  "seitstutz": "side-plank",
  "liegestutze": "push-ups",
  "liegestutz": "push-ups",
  "kniebeugen": "squats",
  "kniebeuge": "squats",
  "ausfallschritte": "forward-lunges",
  "ausfallschritt": "forward-lunges",
  "ruckwartige-ausfallschritte": "reverse-lunges",
  "wadenheben": "calf-raises-straight-knee",
  "klimmzuge": "pull-ups",
  "klimmzug": "pull-ups",
  "negativ-klimmzug": "negative-pull-ups",
  "negativ-klimmzuge": "negative-pull-ups",
  "negative-pull-up": "negative-pull-ups",
  "huftheben": "glute-bridge",
  "beckenheben": "glute-bridge",
  "unterarm-plank": "plank",
  "bergsteiger": "mountain-climbers",
  "wandsitz": "wall-sit",
  "sentadillas": "squats",
  "zancadas": "forward-lunges",
  "plancha": "plank",
  "plancha-lateral": "side-plank",
  "flexiones": "push-ups",
  "dominadas": "pull-ups",
  "puente-de-gluteos": "glute-bridge",
  "elevacion-de-talones": "calf-raises-straight-knee",
  "band-face-pull": "face-pulls",
  "face-pull": "face-pulls",
  "scapular-pull": "scapular-pulls",
  "skapula-pulls": "scapular-pulls",
  // Singular / everyday forms Brocco writes when it isn't quoting the list.
  "squat": "squats",
  "push-up": "push-ups",
  "pushups": "push-ups",
  "pull-up": "pull-ups",
  "lunges": "forward-lunges",
  "lunge": "forward-lunges",
  "reverse-lunge": "reverse-lunges",
  "lateral-lunge": "lateral-lunges",
  "side-lunges": "lateral-lunges",
  "clamshell": "clamshells",
  "fire-hydrant": "fire-hydrants",
  "donkey-kick": "donkey-kicks",
  "calf-raises": "calf-raises-straight-knee",
  "calf-raise": "calf-raises-straight-knee",
  "soleus-raises": "calf-raises-bent-knee",
  "glute-bridges": "glute-bridge",
  "hip-thrusts": "hip-thrust",
  "superman": "superman-hold",
  "supermans": "superman-hold",
  "nordic-curl": "nordic-hamstring-curl",
  "nordic-curls": "nordic-hamstring-curl",
  "step-up": "step-ups",
  "jump-squat": "jump-squats",
  "box-jump": "box-jumps",
  "mountain-climber": "mountain-climbers",
  "russian-twist": "russian-twists",
  "leg-raise": "leg-raises",
  "v-up": "v-ups",
  "bird-dogs": "bird-dog",
  "dead-bugs": "dead-bug",
  "side-planks": "side-plank",
  "forearm-plank": "plank",
  "open-book": "thoracic-rotation",
  "open-books": "thoracic-rotation",
  "child-pose": "childs-pose",
  "down-dog": "downward-dog",
  "downward-facing-dog": "downward-dog",
  "upward-facing-dog": "upward-dog",
  "cobra": "cobra-pose",
  "sphinx": "sphinx-pose",
  "pigeon": "pigeon-pose",
  "lizard": "lizard-pose",
  "frog": "frog-pose",
  "happy-baby-pose": "happy-baby",
  "figure-four": "reclined-figure-four",
  "figure-4-stretch": "reclined-figure-four",
  "90-90-hip-stretch": "ninety-ninety-hip-stretch",
  "90-90": "ninety-ninety-hip-stretch",
  "worlds-greatest": "worlds-greatest-stretch",
  "trx-row": "trx-rows",
  "trx-squat": "trx-squats",
  "trx-curl": "trx-biceps-curl",
  "trx-knee-tuck": "trx-knee-tucks",
  "trx-press": "trx-chest-press",
  "kettlebell-swings": "kettlebell-swing",
  "russian-kettlebell-swing": "kettlebell-swing",
  "kb-swing": "kettlebell-swing",
  "kb-swings": "kettlebell-swing",
  "goblet-squat": "kettlebell-goblet-squat",
  "goblet-squats": "kettlebell-goblet-squat",
  "kettlebell-row": "kettlebell-rows",
  "suitcase-carry": "kettlebell-suitcase-carry",
  "band-squat": "band-squats",
  "band-row": "band-seated-rows",
  "band-rows": "band-seated-rows",
  "band-curls": "band-biceps-curls",
  "band-pull-through": "band-pull-throughs",
  "assisted-pull-ups": "band-assisted-pull-ups",
  "kettlebell-squat": "kettlebell-goblet-squat",
  "kettlebell-squats": "kettlebell-goblet-squat",
  "kettlebell-overhead-press": "kettlebell-press",
  "band-pulldown": "band-lat-pulldown",
  "band-pull-down": "band-lat-pulldown",
  "band-pulldowns": "band-lat-pulldown",
  "kettlebell-schwung": "kettlebell-swing",
  "kettlebell-kreuzheben": "kettlebell-deadlift",
  "goblet-kniebeuge": "kettlebell-goblet-squat",
  "goblet-kniebeugen": "kettlebell-goblet-squat",
  "sentadilla-goblet": "kettlebell-goblet-squat",
  "swing-con-kettlebell": "kettlebell-swing",
  "trx-rudern": "trx-rows",
  "remo-en-trx": "trx-rows",
  "remo-trx": "trx-rows",
  "dead-hang": "hang",
  "hangboard-hang": "hang",
};

/**
 * Every query token has to be covered by the candidate, so "Hollow Hold"
 * finds "hollow body hold" while "Scapular Pulls" does NOT collapse onto
 * "scapular push-ups" — a different exercise that happens to share a word.
 */
/** "squats" and "squat" are the same word here ("press" stays "press"). */
const stem = (t: string) => (t.length > 3 && t.endsWith("s") && !t.endsWith("ss") ? t.slice(0, -1) : t);
const words = (slug: string) => slug.split("-").filter((t) => t.length > 2).map(stem);

function fuzzyEntry(slug: string): ExerciseArt | null {
  const q = words(slug);
  if (q.length === 0) return null;
  let best: ExerciseArt | null = null;
  let bestScore = 0;
  for (const e of EXERCISE_ART) {
    // A loaded variant is only a guess when the name asks for that kit: a bare
    // "Chest press" or "Deadlift" must not turn into a suspension or band drill.
    if (e.equipment && (q.length < 2 || !q.includes(stem(e.slug.split("-")[0])))) continue;
    const tokens = new Set(words(e.slug));
    if (!q.every((t) => tokens.has(t))) continue;
    const score = q.length / Math.max(q.length, tokens.size);
    if (score > bestScore) { best = e; bestScore = score; }
  }
  return bestScore >= 0.5 ? best : null;
}

/** Is this a slug we have a diagram for? (validates create_workout's `art`) */
export function isArtSlug(slug: string): boolean {
  return BY_SLUG.has(slug);
}

/**
 * Brocco is told to use the LABELS verbatim, and a label doesn't always
 * normalise onto its slug ("Garland (deep squat)" is garland-pose).
 */
const BY_LABEL = new Map(EXERCISE_ART.map((e) => [exerciseSlug(e.label), e]));

/** The registry entry for a name as written (aliases NOT followed — see artEntryFor). */
function rawEntryFor(name: string): ExerciseArt | null {
  const slug = exerciseSlug(name);
  const direct = BY_SLUG.get(slug) ?? BY_LABEL.get(slug);
  if (direct) return direct;
  const aliased = ALIASES[slug];
  if (aliased) return BY_SLUG.get(aliased) ?? null;
  return fuzzyEntry(slug);
}

/** The entry whose picture and how-to describe this exercise, or null. */
export function artEntryFor(name: string, artKey?: string | null): ExerciseArt | null {
  const entry = (artKey ? BY_SLUG.get(artKey) : undefined) ?? rawEntryFor(name);
  return entry ? canonical(entry) : null;
}

// Ids whose art has actually been curated into public/exercise-art/.
// Maintained by `scripts/gen-exercise-art.ts --promote` — never edit by hand.
// Gating on this (rather than registry membership) means the player never
// renders a broken image for an exercise we haven't drawn yet.
import READY from "./exercise-art-ready.json";

const READY_SLUGS = new Set(READY as string[]);

const file = (id: string) => `/exercise-art/${id}.png`;

/** Public path of this exercise's primary diagram, or null if we don't have one. */
export function artPathFor(name: string, artKey?: string | null): string | null {
  const entry = artEntryFor(name, artKey);
  return entry && READY_SLUGS.has(entry.slug) ? file(entry.slug) : null;
}

/** Extra perspectives (top/front/side) of the primary position — never the primary itself. */
export function artExtraViewsFor(name: string, artKey?: string | null): Array<{ src: string; view: ArtViewKey }> {
  const entry = artEntryFor(name, artKey);
  if (!entry) return [];
  const out: Array<{ src: string; view: ArtViewKey }> = [];
  for (const v of entry.views || []) {
    const id = `${entry.slug}--${v.key}`;
    if (READY_SLUGS.has(id)) out.push({ src: file(id), view: v.key });
  }
  return out;
}

/** "Side plank (right)" / "(rechts)" / "(derecha)" — the picture is drawn for the left and mirrored for the right. */
export function isRightSide(name: string): boolean {
  return /\b(?:right|rechts|derecha|derecho)\b/i.test(name);
}
