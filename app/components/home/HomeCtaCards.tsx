import { Link } from "react-router";
import { Box } from "../ui/Box";
import { Heading3 } from "../ui/Typography";

const JOIN_CARD = {
  title: "Join for free",
  body: "Create an account on our site to RSVP for events, get notified about new ones, and join the community.",
  href: "/signup",
  cta: "Create an account",
};

const DONATE_CARD = {
  title: "Support our community",
  body: "We're an all-volunteer nonprofit — your donation helps us keep hosting open mics, showcases, and workshops.",
  href: "/donations",
  cta: "Donate",
};

const cards = [
  JOIN_CARD,
  {
    title: "Perform at a showcase",
    body: "Request a slot at one of our showcase venues and share your original songs with the community.",
    href: "/showcases",
    cta: "Request a slot",
  },
  {
    title: "Volunteer with us",
    body: "We're an all-volunteer organization — come help with hosting, promotion, photography, and more.",
    href: "/volunteer",
    cta: "Get involved",
  },
];

type Props = {
  loggedIn: boolean;
};

export default function HomeCtaCards({ loggedIn }: Props) {
  const visibleCards = loggedIn
    ? cards.map((card) => (card === JOIN_CARD ? DONATE_CARD : card))
    : cards;

  return (
    <section className="mb-16 grid gap-6 sm:grid-cols-3">
      {visibleCards.map((card) => (
        <Box key={card.title} variant="secondary" className="grid">
          <div className="flex h-full flex-col">
            <Heading3 className="mb-2">{card.title}</Heading3>
            <p className="grow mb-4 text-sm">{card.body}</p>
            <Link
              to={card.href}
              className="bg-almost-black text-white rounded-full px-6 py-2 text-center font-semibold hover:bg-gray-700 transition-colors"
            >
              {card.cta}
            </Link>
          </div>
        </Box>
      ))}
    </section>
  );
}
