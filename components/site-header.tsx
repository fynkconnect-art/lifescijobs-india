import Image from "next/image";
import Link from "next/link";

export function SiteHeader() {
  return (
    <header className="today-header">
      <div className="today-wrap today-header-inner">
        <Link href="/" className="today-brand" aria-label="PharmaPatrika home">
          <Image
            src="/brand/pharmapatrika-logo.svg"
            alt="PharmaPatrika — India’s Daily Life-Science Jobs & Classifieds"
            width={1167}
            height={300}
            priority
          />
        </Link>
        <nav className="today-nav" aria-label="Main navigation">
          <Link href="/jobs">Find jobs</Link>
          <Link href="/companies">Companies</Link>
          <Link href="/roles">Career paths</Link>
          <Link className="today-post-link" href="/post-job">For employers</Link>
        </nav>
      </div>
    </header>
  );
}
