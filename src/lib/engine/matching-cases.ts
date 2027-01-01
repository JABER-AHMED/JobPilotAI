// Each label describes the posting for the specified profile, independent of the scoring weights.
export const cases: { ad: string; skills: string; gap: boolean; hits?: number; years?: number; languages?: string }[] = [
  { ad: "Java and React required.", skills: "JavaScript, React", gap: true, hits: 1 },
  { ad: "Requirements: JavaScript, React, NodeJS.", skills: "Java, React.js, Node.js", gap: true, hits: 2 },
  { ad: "Krav: Postgres och Vue.js", skills: "PostgreSQL, Vue", gap: false, hits: 2 },
  { ad: "Required: Node.js and PostgreSQL", skills: "NodeJS, Node.js, Postgres", gap: false, hits: 2 },
  { ad: "Krav: React och Java. Meriterande: Python.", skills: "React, Python", gap: true },
  { ad: "Required: Java or Kotlin and Docker", skills: "Kotlin", gap: true },
  { ad: "Required: Java or Kotlin and Docker", skills: "Kotlin, Docker", gap: false },
  { ad: "Krav: React eller Vue samt Python", skills: "Python", gap: true },
  { ad: "Krav: React eller Vue samt Python", skills: "Python, Vue", gap: false },
  { ad: "Requirements: AWS or Azure, Java or Kotlin", skills: "AWS", gap: true },
  { ad: "Requirements: AWS or Azure, Java or Kotlin", skills: "Azure, Java", gap: false },
  { ad: "Required: Docker and Java or Kotlin", skills: "Docker", gap: true },
  { ad: "Required: React, Java and Docker. AWS preferred.", skills: "React, Docker, Java", gap: false },
  { ad: "Required: Java, Python preferred.", skills: "Python", gap: true },
  { ad: "Java required, but Python is optional.", skills: "Java", gap: false },
  { ad: "Krav: Java, men Python är meriterande.", skills: "Python", gap: true },
  { ad: "React is preferred but Java is required.", skills: "React", gap: true },
  { ad: "Krav:\n• TypeScript\n• Node.js\nMeriterande:\n• Java", skills: "TypeScript, NodeJS", gap: false },
  { ad: "Required skills:\nJava\nNice to have:\nReact", skills: "React", gap: true },
  { ad: "Requirements:\nJava\nAbout us:\nWe use React", skills: "Java", gap: false },
  { ad: "Java is not required. React is required.", skills: "React, Java", gap: false, hits: 1 },
  { ad: "Java är inget krav. Krav: React.", skills: "React, Java", gap: false, hits: 1 },
  { ad: "Swift is required. Kotlin is optional.", skills: "Kotlin", gap: true },
  { ad: "Must have C++ and C#.", skills: "C, C#", gap: true, hits: 1 },
  { ad: "Krav: Flytande svenska.", skills: "React", languages: "Svenska B1", gap: true },
  { ad: "Krav: Flytande svenska.", skills: "React", languages: "Swedish C1", gap: false },
  { ad: "Swedish is not required. Fluent English preferred.", skills: "React", gap: false },
  { ad: "Minst 4 års erfarenhet. Meriterande: 8 års erfarenhet.", skills: "React", gap: false, years: 4 },
  { ad: "5+ years of experience required, 8 years of experience preferred.", skills: "React", gap: false, years: 5 },
  { ad: "Requirements: 3–5 years of experience in React.", skills: "React", gap: false, years: 3 },
  { ad: "Krav: 4 års erfarenhet av C#. Önskvärt: 7 års erfarenhet.", skills: "C#", gap: false, years: 4 },
  { ad: "5 years of experience preferred.", skills: "React", gap: false },
  { ad: "Required: K8s and Docker", skills: "Docker, Kubernetes", gap: false, hits: 2 },
  { ad: "Krav: Kubernetes", skills: "K8s", gap: false, hits: 1 },
];

export function evaluateCases(score: typeof import("./scoring").scoreJob) {
  const failures: string[] = [];
  let tp=0, fp=0, fn=0;
  for (const {ad, skills, languages, gap, hits, years} of cases) {
    const {signals} = score({title:"Developer",description:ad},{skills,languages,yearsExperience:"6"},
      {targetRoles:["Developer"],allowedLocations:[],allowedEmploymentTypes:[]});
    const predicted = signals.requirementGaps.length > 0;
    if (predicted && gap) tp++;
    if (predicted && !gap) fp++;
    if (!predicted && gap) fn++;
    if (predicted !== gap || (hits !== undefined && hits !== signals.skillsMatched.length) || (years ?? null) !== signals.requiredYears)
      failures.push(ad + " [" + skills + "]");
  }
  return {passed:cases.length - failures.length,total:cases.length,tp,fp,fn,failures};
}
