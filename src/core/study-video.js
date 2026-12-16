(() => {
  const videoPattern = /^[A-Za-z0-9_-]{11}$/;
  const channelPattern = /^UC[A-Za-z0-9_-]{22}$/;
  const channels = new Set([
    "UCEBb1b_L6zDS3xTUrIALZOw", // MIT OpenCourseWare
    "UC4a-Gbdw7vOaccHmFo40b9g", // Khan Academy
    "UCYO_jab_esuFRV4b17AJtAw", // 3Blue1Brown
    "UC640y4UvDAlya_WOj5U4pfA", // NPTEL
    "UCR_faRupOZjPVB0rAg4sxRQ", // Khan Academy India, Hindi medium
    "UCT0s92hGjqLX6p7qY9BBrSA", // NCERT Official
    "UC3HS6gQ79jjn4xHxogw0HiA", // Magnet Brains
    "UCU0kWLAbhVGxXarmE3b8rHg", // Khan Academy India, Hinglish
    "UCoHhuummRZaIVX7bD4t2czg", // Professor Leonard
    "UCEWpbFLzoYGPfuWUMFPSaoA", // The Organic Chemistry Tutor
    "UCQYMhOMi_Cdj1CEAU-fv80A", // Neso Academy
    "UCX6b17PVsYBQ0ip5gyeme-Q", // CrashCourse
    "UCg4BkaHyyE_4-RvEMJ2PTtA", // Khan Academy India, English
    "UCABccZjx3f-idgDn7jIa4xQ", // CEC UGC
    "UC4EX8zLiBUalk704IX_zu1Q", // Easy Engineering Classes
    "UC4Kh0VSxZmLvHfRRF8wLqrA", // University Academy
    "UClEEsT7DkdVO_fkrBw0OTrA", // mycodeschool
    "UCCWi3hpnq_Pe03nGxuS7isg", // CampusX
    "UC24K8-tMIa04qt61Npiv5KQ", // Biology Simplified Tamil
    "UCb2GCoLSBXjmI_Qj1vk-44g", // Amoeba Sisters
    "UCS3wWlfGUijnRIf745lRl2A", // FuseSchool
    "UCYqACVYl0c0BhlVN6X2HIMg", // Flipping Physics
    "UCNVMxRMEwvo9AS-Jfh6fQFg", // Mathispower4u
    "UCBuMwlP7kHkNxdPAqtFSJTw", // Math Antics
    "UCQv3dpUXUWvDFQarHrS5P9A", // Brian McLogan
    "UCN8wTUlSAroLslWyf87E2pw", // eigenchris
    "UC6QYFutt9cluQ3uSM963_KQ", // Ninja Nerd
    "UCUHW94eEFW7hkUMVaZz4eDg", // minutephysics
    "UC8butISFwT-Wl7EV0hUK0BQ", // freeCodeCamp
    "UCCezIgC97PvUuR4_gbFUs5g", // Corey Schafer
    "UCJZv4d5rbIKd4QHMPkcABCw", // Kevin Powell
    "UC-5QQuejPrfzryw1NDsS6zg", // structurefree
    "UCBkOVp1Cqz4MR0LYR8vKpZg", // All About Electronics
    "UCXAS_Ekkq0iFJ9dSUIkcAkw", // The Efficient Engineer
    "UCUKKQwBQZczpYzETkZNxi-w", // RealPars
    "UCBa5G_ESCn8Yd4vw5U-gIcg", // Stanford Online
    "UC4EY_qnSeAP1xGsh61eOoJA", // YaleCourses
    "UCnkEhPBMZcEO0QGu51fDFDg", // Marginal Revolution University
    "UC_bOoi0e3L3SJ1xx5TZWHPw", // Heimler’s History
    "UC1t6kKXoBvjdr8m9KJ2Fx7A", // Gresham College
  ]);
  // Exact lesson IDs from the MIT 6.0001 course, Khan calculus and NPTEL truss analysis.
  // A pasted playlist parameter does not establish membership in a course.
  const lessons = new Set([
    "ytpJdnlu9ug", "nykOeWgQcHM", "0jljZRnHwOI", "SE4P7IVCunE", "MjbuarJ7SE0",
    "RvRKT-jXvko", "WPSeyjX1-4s", "9H6muyZjms0", "EKvHQc3QEow", "xuAiQOzIkWY", "9souyxVuFYY",
  ]);
  const featured = [
    {
      channel: "UCEBb1b_L6zDS3xTUrIALZOw", name: "MIT OpenCourseWare",
      videos: [
        { id: "nykOeWgQcHM", title: "What is Computation?" },
        { id: "WPSeyjX1-4s", title: "Recursion and Dictionaries" },
      ],
    },
    {
      channel: "UC4a-Gbdw7vOaccHmFo40b9g", name: "Khan Academy",
      videos: [
        { id: "EKvHQc3QEow", title: "Derivatives introduction" },
        { id: "xuAiQOzIkWY", title: "Differentiability and continuity" },
      ],
    },
    {
      channel: "UC640y4UvDAlya_WOj5U4pfA", name: "NPTEL",
      videos: [{ id: "9souyxVuFYY", title: "Analysis of the truss system" }],
    },
  ];
  const distracting = /\b(?:vlog|reaction|prank|memes?|gameplay|walkthrough gameplay|playthrough|fortnite|roblox|trailer|music video|dance cover|official song|study with me|study motivation|study routine|day in (?:my|the) life|lofi|lo-fi|unboxing|giveaway|highlights|shorts compilation)\b/i;
  const instruction = /\b(?:lesson|lecture|tutorial|course|worked example|step.by.step|explained|explain|how to (?:solve|calculate|derive|learn|write|use)|introduction to|derivation|proof|practice problems?|problem solving|revision|class (?:[1-9]|1[0-2])|jee|neet|ncert|cbse|igcse|gcse)\b|गणित|विज्ञान|व्याख्या|कक्षा/u;
  const subject = /\b(?:algebra|calculus|trigonometry|geometry|derivative|differentiation|differential|integral|equation|fraction|math(?:ematics)?|statistics|probability|physics|chemistry|biology|science|economics|history|grammar|geography|programming|python|javascript|java|coding|algorithm|database|recursion|engineering|mechanics|statics|truss|electrostatics|circuit|thermodynamics|accounting|photosynthesis|genetics|literature|language|neuroscience|topology|fourier|eigenvalue|vector|matrices)\b|गणित|भौतिकी|रसायन|जीवविज्ञान|इतिहास|व्याकरण/u;
  const teachingDetail = /\b(?:learn|solve|derive|calculate|explain|demonstrate|exercise|example|worksheet|chapter|lesson|lecture|syllabus|students|exam|classroom|understand|proof|formula|revision)\b|उदाहरण|अध्याय|परीक्षा|समझ/u;
  const lessonDescription = /\b(?:in this (?:lesson|lecture|tutorial|worked example)|this (?:lesson|lecture|tutorial) (?:covers|explains|demonstrates)|we (?:derive|calculate|solve))\b/;

  function videoId(url) {
    const path = url.pathname;
    const watchIds = path === "/watch" ? url.searchParams.getAll("v") : [];
    const candidate = path === "/watch" ? (watchIds.length === 1 ? watchIds[0] : "")
      : path.match(/^\/(?:shorts|embed|live|v)\/([^/]+)\/?$/)?.[1];
    return videoPattern.test(candidate || "") ? candidate : "";
  }

  function videoRoute(path) {
    return /^\/(?:watch|shorts|embed|live|v)(?:\/|$)/.test(path);
  }

  function searchDestination(value, origin) {
    try {
      const url = new URL(value);
      return url.origin === origin && url.pathname === "/results" && url.searchParams.has("search_query") ? url.href : "";
    } catch {
      return "";
    }
  }

  function classify({ title = "", description = "", chapters = 0, channelId = "" }, id) {
    if (lessons.has(id)) return "allow";
    const heading = title.normalize("NFKC").toLowerCase().slice(0, 250);
    if (distracting.test(heading)) return "block";
    if (channels.has(channelId)) return "allow";
    const details = description.normalize("NFKC").toLowerCase().slice(0, 3500);
    if ((instruction.test(heading) || lessonDescription.test(details)) && subject.test(`${heading} ${details}`) &&
      (teachingDetail.test(details) || chapters >= 2)) return "allow";
    return "unknown";
  }

  function readPlayerResponse(source, id) {
    const header = /\bytInitialPlayerResponse\s*=\s*(?=\{)/g;
    for (const match of source.matchAll(header)) {
      const start = match.index + match[0].length;
      let depth = 0;
      let quoted = false;
      for (let index = start; index < Math.min(source.length, start + 1_000_000); index++) {
        const char = source[index];
        if (quoted) {
          if (char === "\\") index++;
          else if (char === '"') quoted = false;
        } else if (char === '"') quoted = true;
        else if (char === "{") depth++;
        else if (char === "}" && --depth === 0) {
          try {
            const player = JSON.parse(source.slice(start, index + 1));
            const details = player.videoDetails;
            if (details?.videoId !== id || typeof details.title !== "string") break;
            const description = typeof details.shortDescription === "string" ? details.shortDescription : "";
            return {
              title: details.title,
              description,
              chapters: chapterCount(description),
              channelId: channelPattern.test(details.channelId || "") ? details.channelId : "",
              owner: player.microformat?.playerMicroformatRenderer?.ownerProfileUrl,
              complete: true,
            };
          } catch { break; }
        }
      }
    }
    return null;
  }

  function chapterCount(description) {
    return (description.match(/^\s*(?:\d{1,2}:)?\d{1,2}:\d{2}\s+\S/gm) || []).length;
  }

  globalThis.FocusUpStudyVideo = Object.freeze({
    videoId, videoRoute, searchDestination, classify, readPlayerResponse, chapterCount,
    isVideoId: id => typeof id === "string" && videoPattern.test(id),
    isPreapprovedVideo: id => lessons.has(id),
    approvedChannels: Object.freeze([...channels]),
    featured: channel => featured.find(group => group.channel === channel),
  });
})();
