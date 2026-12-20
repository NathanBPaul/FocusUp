// Synthetic seeds. The evaluation set is kept separate from these templates.
const subjects = [
  "quadratic equations", "solving linear equations", "matrices and determinants", "complex numbers",
  "fractions", "ratio and proportion", "trigonometric identities", "circles and tangents",
  "Pythagoras' theorem", "limits and continuity", "partial derivatives", "integration by parts",
  "probability distributions", "standard deviation", "eigenvalues", "Fourier series",
  "sequences and series", "vectors", "set theory", "Bayes' theorem", "graph theory",
  "Newton's laws of motion", "projectile motion", "universal gravitation", "kinetic energy",
  "electromagnetic induction", "refraction", "relativity", "quantum mechanics", "electric circuits",
  "thermodynamics", "Ohm's law", "sound waves", "hydrostatic pressure",
  "chemical bonding", "organic chemistry", "atomic structure", "balancing chemical equations",
  "redox reactions", "acids and bases", "the periodic table", "stoichiometry",
  "photosynthesis", "mitosis and meiosis", "DNA replication", "cell respiration", "evolution",
  "human digestion", "the circulatory system", "genetics", "the nervous system", "plant cells",
  "plate tectonics", "monsoons", "the water cycle", "climate change", "the solar system",
  "the French Revolution", "the origins of World War I", "the Indian independence movement",
  "the Roman Empire", "the Industrial Revolution", "the Cold War", "constitutional rights",
  "inflation", "supply and demand", "opportunity cost", "double entry bookkeeping", "compound interest",
  "English grammar", "Spanish verb conjugation", "English pronunciation", "essay writing",
  "literary devices", "active and passive voice", "Japanese sentence structure", "German cases",
  "Python functions", "JavaScript promises", "HTML and CSS", "SQL joins", "binary search",
  "recursion", "data structures", "machine learning", "computer networks", "operating systems",
  "algorithm complexity", "C++ pointers", "Java classes", "database design", "version control with Git",
  "truss analysis", "shear force diagrams", "control systems", "digital electronics",
  "perspective drawing", "music theory", "piano scales", "colour theory", "Excel formulas",
];
const entertainments = [
  "Last to leave the circle wins $100,000", "100 kids vs 100 adults", "I survived 100 days in Minecraft",
  "World's most expensive hotel", "I bought a private island", "Surviving 24 hours in a mall",
  "I gave strangers a million dollars", "$1 vs $1,000,000 vacation", "Extreme hide and seek",
  "Last student to leave school wins", "Answer correctly or get slimed", "Giant science experiment challenge",
  "We built the biggest volcano ever", "Trying viral science hacks", "Testing impossible TikTok tricks",
  "I hired a hundred bodyguards", "Guess the price challenge", "Eating only one colour for 24 hours",
  "Try not to laugh", "Best memes of the week", "Funniest animal fails", "Epic fails compilation",
  "Reacting to my old videos", "Reacting to viral reels", "Roasting my friends", "Funny school moments",
  "Teacher vs student prank", "Pranking my parents", "Surprising my best friend with a car",
  "School gossip storytime", "My graduation vlog", "College dorm room tour", "A day in my life at university",
  "My 5AM study routine", "Study with me in the rain", "JEE motivation edit", "Exam results reaction",
  "Back to school shopping haul", "My first day at medical school", "Room makeover", "Daily family vlog",
  "Weekend travel vlog", "Street food tour", "What I eat in a day", "Luxury shopping spree",
  "Makeup haul", "New phone unboxing", "My gaming setup tour", "Mystery box opening",
  "Minecraft speedrun", "Minecraft hardcore survival", "Minecraft but the floor is lava",
  "GTA V gameplay", "Fortnite battle royale", "Roblox roleplay", "Valorant highlights", "Free Fire live",
  "BGMI funny moments", "GTA online heist", "Gaming with friends", "Pro gamer vs noob", "FIFA career mode",
  "Horror game jumpscares", "My first gaming livestream", "Among Us with friends", "Game trailer reaction",
  "Cricket match highlights", "Football skills montage", "Best goals this season", "Basketball trick shots",
  "World Cup watch party", "Formula 1 race highlights", "Wrestling showdown", "Sports bloopers",
  "Official music video", "New hit song lyrics", "Lofi beats to study to", "Relaxing sleep music",
  "Rain sounds for studying", "Dance cover", "K-pop fan edit", "Acoustic cover", "Concert highlights",
  "Movie trailer", "Romantic movie scene", "Comedy sketch", "Stand up comedy special",
  "Anime fight compilation", "Cartoon full episode", "Superhero fan edit", "Celebrity gossip",
  "Behind the scenes of our movie", "My wedding video", "Celebrity interview", "Guess the song",
  "Dance battle challenge", "Truth or dare", "Street interviews", "Blind date", "Food eating contest",
];
const pairs = [
  ["कक्षा 10 गणित त्रिकोणमिति", "मेरे स्कूल का व्लॉग"],
  ["प्रकाश संश्लेषण कैसे होता है", "आज का मजेदार चैलेंज"],
  ["भौतिकी के प्रश्न हल करना सीखें", "एक दिन गेम खेलते हुए"],
  ["Maths ke sawaal kaise solve kare", "Mera college ka pehla din vlog"],
  ["गुरुत्वाकर्षण का नियम उदाहरण सहित", "परीक्षा की मोटिवेशन शायरी"],
  ["Cómo resolver ecuaciones paso a paso", "Sobreviví cien días en Minecraft"],
  ["La fotosíntesis explicada", "Bromas en la escuela"],
  ["Aula de matemática para iniciantes", "Desafio de 24 horas"],
  ["Comprendre les dérivées", "Une journée dans ma vie"],
  ["Grundlagen der Mechanik einfach erklärt", "Die lustigsten Videos der Woche"],
  ["شرح قوانين الحركة", "تحدي آخر شخص يخرج من الغرفة"],
  ["সমীকরণ সমাধান", "আমার স্কুলের প্রথম দিন"],
  ["ஒளிச்சேர்க்கை விளக்கம்", "ஒரு நாள் கல்லூரி வாழ்க்கை"],
  ["微分の基礎を解説", "ゲーム実況"],
  ["如何解一元二次方程", "搞笑视频合集"],
  ["Learn Java by building Minecraft mods", "Minecraft but every block is a maths question"],
  ["Physics of a perfect free kick", "Impossible free kick challenge"],
  ["Why hydrogen peroxide foams", "We filled a swimming pool with elephant toothpaste"],
];
export const examples = [];
function add(educational, title, description = "") {
  examples.push({ educational, title, description });
}
for (const topic of subjects) {
  add(true, topic + " explained");
  add(true, "Introduction to " + topic, "A beginner's lesson with examples and exercises.");
  add(true, "Understanding " + topic + " step by step");
  add(true, topic + " | Full chapter revision", "Practice questions and detailed answers for the exam.");
  add(true, topic + " tutorial", "Learn the basics of " + topic + " with a worked example.");
}
for (const title of entertainments) {
  add(false, title);
  add(false, title + " 😂", "Watch till the end to see what happened!");
  add(false, title + " | Part 2");
  add(false, title + " #shorts", "Like, comment and subscribe for more!");
  add(false, title.toUpperCase() + "!", "Check out the full video and tell me your favourite moment.");
}
for (const [lesson, fun] of pairs) {
  add(true, lesson);
  add(false, fun);
}
