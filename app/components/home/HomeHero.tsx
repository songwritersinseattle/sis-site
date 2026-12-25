import { Link } from "react-router";
import HeroImage from "./images/Slideshow_1.jpg";

export default function HomeHero() {
  return (
    <div className="relative -mx-5 sm:mx-0 mb-16 overflow-hidden sm:rounded-xl">
      <img
        src={HeroImage}
        alt=""
        className="absolute inset-0 h-full w-full object-cover"
      />
      <div className="absolute inset-0 bg-almost-black/50" />

      <div className="relative px-6 py-20 sm:py-28 text-center text-white">
        <h1 className="font-serif text-4xl sm:text-5xl font-bold mb-4">
          Songwriters in Seattle
        </h1>
        <p className="text-lg sm:text-xl max-w-2xl mx-auto mb-8 text-light-grey">
          A community of Pacific Northwest songwriters
          <br />
          offering open mics, showcases, workshops, and more.
        </p>
        <div className="flex flex-wrap justify-center gap-4">
          <Link
            to="/signup"
            className="bg-sis-red text-white rounded-full px-8 py-3 font-semibold hover:bg-sis-red/80 transition-colors"
          >
            Join us
          </Link>
          <a
            href="/donations"
            className="border-2 border-white text-white rounded-full px-8 py-3 font-semibold hover:bg-white hover:text-almost-black transition-colors"
          >
            Donate
          </a>
        </div>
      </div>
    </div>
  );
}
