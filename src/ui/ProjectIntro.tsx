interface ProjectIntroProps {
  version: string;
}

export function ProjectIntro({ version }: ProjectIntroProps) {
  return (
    <section className="project-intro" aria-labelledby="project-title">
      <h1 id="project-title">WORLD : REWRITE</h1>
      <p className="project-version">{`V${version} DEV`}</p>
    </section>
  );
}
