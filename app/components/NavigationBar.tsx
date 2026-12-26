import { loginPath } from "~/lib/loginPath";
import { NavigationMenu } from "radix-ui";
import styles from "./NavigationBar.module.css";
import {
  CaretDownIcon,
  EnvelopeClosedIcon,
  HamburgerMenuIcon,
  Cross1Icon,
  FileTextIcon,
  HeartFilledIcon,
  InstagramLogoIcon,
  Pencil2Icon,
  PersonIcon,
  VideoIcon,
} from "@radix-ui/react-icons";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import clsx from "clsx";
import { adminLinks } from "~/components/adminNavigation";
import { Link, useLocation } from "react-router";
import { useCurrentUser } from "~/lib/client-user-api";
import { useAppAbility } from "~/components/auth/AppAbility";
import { externalLinkProps, LinkLabel } from "~/lib/external-link";
import { UnreadConversationCountResponse } from "~/lib/api-types/unread-conversation-count";
import { useWhenChanged } from "~/lib/hooks/useWhenChanged";
import type {
  NavigationData,
  NavigationDataItem,
  NavigationIconName,
  NavigationLink,
  NavigationRawLink,
  NavigationSubmenu,
  NavigationSubmenuEntry,
} from "~/lib/navigation";

// The icons a link can name with `icon` (NAVIGATION_ICON_NAMES in
// ~/lib/navigation): the names are checked when the menu is read from the
// database, and `satisfies` here makes a name without an icon a type error.
const NAVIGATION_ICONS = {
  document: FileTextIcon,
  heart: HeartFilledIcon,
  instagram: InstagramLogoIcon,
  pencil: Pencil2Icon,
  video: VideoIcon,
} as const satisfies Record<NavigationIconName, unknown>;

// The menu as the server sends it, plus the entries this bar adds itself (Log
// In, Messages, the account menu), whose titles are React nodes.
type Title = ReactNode;
type NavigationItem = NavigationDataItem<Title>;
type SubmenuEntry = NavigationSubmenuEntry<Title>;
type Link_ = NavigationLink<Title>;

function isDivider(
  entry: SubmenuEntry,
): entry is Extract<SubmenuEntry, { type: "divider" }> {
  return "type" in entry && entry.type === "divider";
}

function isHeading(
  entry: SubmenuEntry,
): entry is Extract<SubmenuEntry, { type: "heading" }> {
  return "type" in entry && entry.type === "heading";
}

function isRawLink(link: Link_): link is NavigationRawLink<Title> {
  return "path" in link;
}

// Radix's own hover-out close timer (150ms, not configurable) is often too
// short to cross the gap between a trigger and its dropdown content without
// the menu closing first. We add this on top of it before actually closing,
// but only for a plain hover-out — a click-pinned menu, or an explicit
// dismissal (link click, Escape, outside click/focus), closes immediately.
const HOVER_CLOSE_GRACE_MS = 250;

type RadixMenuItemWithContentProps = {
  title: ReactNode;
  itemValue: string;
  onTriggerClickMarker: (itemValue: string) => void;
  onExplicitDismiss: () => void;
  children: ReactNode;
};

function RadixMenuItemWithContent({
  title,
  itemValue,
  onTriggerClickMarker,
  onExplicitDismiss,
  children,
}: RadixMenuItemWithContentProps) {
  return (
    <NavigationMenu.Item value={itemValue}>
      <NavigationMenu.Trigger
        className={styles.NavigationMenuTrigger}
        onClick={() => onTriggerClickMarker(itemValue)}
      >
        {title} <CaretDownIcon className={styles.CaretDown} aria-hidden />
      </NavigationMenu.Trigger>
      <NavigationMenu.Content
        className={styles.NavigationMenuContent}
        onEscapeKeyDown={onExplicitDismiss}
        onPointerDownOutside={onExplicitDismiss}
        onFocusOutside={onExplicitDismiss}
      >
        {children}
      </NavigationMenu.Content>
    </NavigationMenu.Item>
  );
}

type RadixSubmenuLinkProps = {
  href: string;
  icon?: NavigationIconName;
  highlight?: boolean;
  onExplicitDismiss: () => void;
  children: ReactNode;
};

function SubmenuHeading({ children }: { children: ReactNode }) {
  return <li className="px-5 py-1 text-sm opacity-70">{children}</li>;
}

function SubmenuDivider() {
  return (
    <li>
      <hr className="my-2 border-current/20" />
    </li>
  );
}

function SubmenuLinkLabel({
  icon,
  highlight,
  children,
}: {
  icon?: NavigationIconName;
  highlight?: boolean;
  children: ReactNode;
}) {
  if (!icon && !highlight) return children;
  const Icon = icon ? NAVIGATION_ICONS[icon] : null;
  return (
    <span
      className={clsx("inline-flex items-center gap-2", {
        "font-bold": highlight,
      })}
    >
      {Icon && <Icon aria-hidden />}
      {children}
    </span>
  );
}

function RadixSubmenuLink({
  href,
  icon,
  highlight,
  onExplicitDismiss,
  children,
}: RadixSubmenuLinkProps) {
  return (
    <NavigationMenu.Link asChild>
      <Link
        to={href}
        className={clsx(
          "transition duration-300 block px-5 py-1 hover:bg-sis-red hover:text-light-grey",
          highlight && "text-sis-red",
        )}
        onClick={onExplicitDismiss}
        {...externalLinkProps(href)}
      >
        <SubmenuLinkLabel icon={icon} highlight={highlight}>
          <LinkLabel href={href}>{children}</LinkLabel>
        </SubmenuLinkLabel>
      </Link>
    </NavigationMenu.Link>
  );
}

function resolveLink(link: Link_) {
  if (isRawLink(link)) {
    return { href: link.path, title: link.title };
  }
  return {
    href: `/${link.page.slug}`,
    title: link.title || link.page.title,
  };
}

type RadixNavigationItemProps = {
  item: NavigationItem;
  itemValue: string;
  onTriggerClickMarker: (itemValue: string) => void;
  onExplicitDismiss: () => void;
};

function RadixNavigationItem({
  item,
  itemValue,
  onTriggerClickMarker,
  onExplicitDismiss,
}: RadixNavigationItemProps) {
  if (item.type === "link") {
    const resolvedLink = resolveLink(item);
    if (!resolvedLink) {
      return null;
    }

    return (
      <NavigationMenu.Item>
        <NavigationMenu.Link asChild>
          <Link
            to={resolvedLink.href}
            {...externalLinkProps(resolvedLink.href)}
          >
            <LinkLabel href={resolvedLink.href}>{resolvedLink.title}</LinkLabel>
          </Link>
        </NavigationMenu.Link>
      </NavigationMenu.Item>
    );
  } else if (item.type === "submenu") {
    return (
      <RadixMenuItemWithContent
        title={item.title}
        itemValue={itemValue}
        onTriggerClickMarker={onTriggerClickMarker}
        onExplicitDismiss={onExplicitDismiss}
      >
        <ul className="flex flex-col py-2">
          {item.links?.map((link, index) => {
            if (isDivider(link)) return <SubmenuDivider key={index} />;
            if (isHeading(link)) {
              return <SubmenuHeading key={index}>{link.title}</SubmenuHeading>;
            }
            const resolvedLink = resolveLink(link);
            if (!resolvedLink) {
              return null;
            }

            return (
              <li key={index}>
                <RadixSubmenuLink
                  href={resolvedLink.href}
                  icon={link.icon}
                  highlight={link.highlight}
                  onExplicitDismiss={onExplicitDismiss}
                >
                  {resolvedLink.title}
                </RadixSubmenuLink>
              </li>
            );
          })}
        </ul>
      </RadixMenuItemWithContent>
    );
  }
}

type PlainNavigationSubmenuProps = {
  item: NavigationSubmenu<Title>;
};

function PlainNavigationSubmenu({ item }: PlainNavigationSubmenuProps) {
  const [open, setOpen] = useState(false);

  return (
    <div>
      <button
        className="font-bold flex items-center gap-1"
        onClick={() => setOpen((prevOpen) => !prevOpen)}
        data-state={open ? "open" : "closed"}
      >
        {item.title} <CaretDownIcon className={styles.CaretDown} aria-hidden />
      </button>
      <ul className={clsx("flex flex-col py-2 pl-5", { hidden: !open })}>
        {item.links?.map((link, index) => {
          if (isDivider(link)) return <SubmenuDivider key={index} />;
          if (isHeading(link)) {
            return <SubmenuHeading key={index}>{link.title}</SubmenuHeading>;
          }
          const resolvedLink = resolveLink(link);
          if (!resolvedLink) {
            return null;
          }

          return (
            <li key={index}>
              <Link
                to={resolvedLink.href}
                // The mobile menu sits on the brand colour, so the desktop
                // treatment (brand-coloured text) would vanish into it: a
                // light background keeps it readable.
                className={clsx(
                  link.highlight &&
                    "inline-block rounded bg-light-grey px-2 py-0.5 text-sis-red",
                )}
                {...externalLinkProps(resolvedLink.href)}
              >
                <SubmenuLinkLabel icon={link.icon} highlight={link.highlight}>
                  <LinkLabel href={resolvedLink.href}>
                    {resolvedLink.title}
                  </LinkLabel>
                </SubmenuLinkLabel>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

type PlainNavigationItemProps = {
  item: NavigationItem;
};

function PlainNavigationItem({ item }: PlainNavigationItemProps) {
  if (item.type === "link") {
    const resolvedLink = resolveLink(item);
    if (!resolvedLink) {
      return null;
    }

    return (
      <div>
        <Link
          to={resolvedLink.href}
          className="font-bold"
          {...externalLinkProps(resolvedLink.href)}
        >
          <LinkLabel href={resolvedLink.href}>{resolvedLink.title}</LinkLabel>
        </Link>
      </div>
    );
  } else if (item.type === "submenu") {
    return <PlainNavigationSubmenu item={item} />;
  }
}

function UnreadCountBadge({
  count,
  className,
}: {
  count: number;
  className: string;
}) {
  return (
    <span
      className={clsx(
        "inline-flex items-center justify-center min-w-5 h-5 px-1 rounded-full text-xs font-bold leading-none",
        className,
      )}
      aria-label={`${count} unread ${count === 1 ? "conversation" : "conversations"}`}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}

function isVisible(
  entry: { audience?: "members" | undefined },
  signedIn: boolean,
): boolean {
  return entry.audience !== "members" || signedIn;
}

// A submenu with the links this viewer can't see taken out.
function withVisibleLinks(
  item: NavigationItem,
  signedIn: boolean,
): NavigationItem {
  if (item.type !== "submenu") return item;
  return {
    ...item,
    links: item.links.filter(
      (link) => isDivider(link) || isHeading(link) || isVisible(link, signedIn),
    ),
  };
}

// The account menu's trigger: the member's photo (or a generic person), with
// the word "Account" shown only in the mobile menu, where it's a text list.
function AccountMenuTitle({ image }: { image: string | null }) {
  return (
    <span className="inline-flex items-center gap-2">
      {image ? (
        <img src={image} alt="" className="w-7 h-7 rounded-full object-cover" />
      ) : (
        <PersonIcon />
      )}
      <span className="lg:sr-only">Account</span>
    </span>
  );
}

// An envelope with the unread count, so new messages are visible without
// opening anything. Spelled out as text in the mobile menu.
function MessagesLinkLabel({ unreadCount }: { unreadCount: number }) {
  return (
    <span className="flex items-center gap-1">
      <EnvelopeClosedIcon aria-hidden />
      <span className="lg:sr-only">Messages</span>
      {unreadCount > 0 && (
        <UnreadCountBadge
          count={unreadCount}
          className="bg-sis-gold text-sis-red"
        />
      )}
    </span>
  );
}

export type NavigationBarProps = {
  navigation: NavigationData;
};

export default function NavigationBar({ navigation }: NavigationBarProps) {
  const [plainNavOpen, setPlainNavOpen] = useState(false);
  const currentUser = useCurrentUser();
  // Read outside the memo below: `ability` is one instance updated in place,
  // so the answer, not the instance, is what the memo should depend on.
  const ability = useAppAbility();
  const adminMenu = ability.canAll("access", "Admin")
    ? adminLinks(ability)
    : [];
  const adminMenuKey = JSON.stringify(adminMenu);
  const location = useLocation();

  // The mobile menu can cover the whole screen, so leaving it open after a
  // navigation (a menu link, the logo, back/forward) looks like nothing
  // happened. `key` changes on every navigation, even to the same URL.
  useWhenChanged(location.key, () => setPlainNavOpen(false));

  const [unreadConversationCount, setUnreadConversationCount] = useState(0);
  useWhenChanged(Boolean(currentUser), (signedIn) => {
    if (!signedIn) setUnreadConversationCount(0);
  });
  useEffect(() => {
    if (!currentUser) return;

    let cancelled = false;

    fetch("/api/unread-conversation-count")
      .then((res) => res.json())
      .then((json) => {
        if (cancelled) return;
        setUnreadConversationCount(
          UnreadConversationCountResponse.parse(json).count,
        );
      })
      .catch((err) => {
        console.error("Error fetching unread conversation count:", err);
      });

    return () => {
      cancelled = true;
    };
    // Re-fetch on every navigation (not just when currentUser changes) so
    // the badge clears once the thread view's loader (#198) marks a
    // conversation's messages read, without needing a full page reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser, location.key]);

  // Desktop dropdown open state, lifted out of Radix so we can (a) add a
  // grace period before a plain hover-out actually closes a menu, and (b)
  // let clicking a trigger "pin" it open like a desktop app's menu bar —
  // it then only closes on an explicit dismissal (click elsewhere, a link
  // navigation, Escape, or losing focus to outside the nav).
  const [openValue, setOpenValue] = useState("");
  const [pinnedValue, setPinnedValue] = useState<string | null>(null);
  const closeTimeoutRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const explicitDismissRef = useRef(false);
  const lastInteractionRef = useRef<{
    type: "click";
    itemValue: string;
  } | null>(null);

  const clearCloseTimeout = useCallback(() => {
    clearTimeout(closeTimeoutRef.current);
  }, []);

  useEffect(() => clearCloseTimeout, [clearCloseTimeout]);

  const handleValueChange = useCallback(
    (newValue: string) => {
      const interaction = lastInteractionRef.current;
      lastInteractionRef.current = null;
      const wasExplicitDismiss = explicitDismissRef.current;
      explicitDismissRef.current = false;

      if (newValue === "") {
        if (interaction?.type === "click") {
          // Radix toggles a trigger's own already-open menu closed on
          // click. If it was already pinned, honor that as "click to
          // close." But if it only got here via hover (not yet pinned —
          // e.g. hover-open followed by a quick click), pin it open
          // instead of letting the click close it out from under the user.
          clearCloseTimeout();
          if (pinnedValue === interaction.itemValue) {
            setPinnedValue(null);
            setOpenValue("");
          } else {
            setPinnedValue(interaction.itemValue);
            setOpenValue(interaction.itemValue);
          }
          return;
        }
        if (wasExplicitDismiss) {
          clearCloseTimeout();
          setPinnedValue(null);
          setOpenValue("");
          return;
        }
        if (pinnedValue) {
          // A pinned menu ignores a plain hover-out; it stays open until
          // explicitly dismissed.
          return;
        }
        clearCloseTimeout();
        closeTimeoutRef.current = setTimeout(
          () => setOpenValue(""),
          HOVER_CLOSE_GRACE_MS,
        );
      } else {
        clearCloseTimeout();
        if (interaction?.type === "click" || pinnedValue) {
          setPinnedValue(newValue);
        }
        setOpenValue(newValue);
      }
    },
    [pinnedValue, clearCloseTimeout],
  );

  const handleTriggerClickMarker = useCallback((itemValue: string) => {
    lastInteractionRef.current = { type: "click", itemValue };
  }, []);

  const handleExplicitDismiss = useCallback(() => {
    explicitDismissRef.current = true;
  }, []);

  const currentUserNavigationData: NavigationData<Title> = useMemo(() => {
    // No caller-supplied ?redirect= here — this is the always-present nav
    // link, so it captures wherever the visitor happens to be instead of
    // sending them back to the homepage after logging in.
    const loginHref = loginPath(location.pathname, location.search);
    const signedIn = Boolean(currentUser);

    const items = navigation.items.flatMap((item) =>
      isVisible(item, signedIn) ? [withVisibleLinks(item, signedIn)] : [],
    );

    if (!currentUser) {
      return {
        items: [
          ...items,
          { type: "link" as const, path: loginHref, title: "Log In" },
        ],
      };
    }

    const adminItems: NavigationItem[] =
      adminMenuKey === "[]"
        ? []
        : [
            {
              type: "submenu",
              title: "Admin",
              links: JSON.parse(adminMenuKey),
            },
          ];

    return {
      items: [
        ...items,
        ...adminItems,
        {
          type: "link" as const,
          path: "/messages",
          title: <MessagesLinkLabel unreadCount={unreadConversationCount} />,
        },
        {
          type: "submenu" as const,
          title: <AccountMenuTitle image={currentUser.image} />,
          links: [
            {
              type: "heading" as const,
              title: `Signed in as ${currentUser.name}`,
            },
            { path: "/my-account", title: "My Account" },
            { path: "/logout", title: "Log Out" },
          ],
        },
      ],
    };
  }, [
    navigation,
    currentUser,
    adminMenuKey,
    location.pathname,
    location.search,
    unreadConversationCount,
  ]);

  return (
    <header className="bg-sis-red text-sis-gold w-full pt-5 pb-5 text-lg">
      <div className="w-full max-w-335 ml-auto mr-auto flex flex-col gap-2 lg:flex-row lg:items-center px-5">
        <div className="grow">
          <div className="flex">
            <div className="grow flex items-center">
              <div className="grow">
                <Link to="/" className="text-2xl font-extrabold tracking-tight">
                  Songwriters in Seattle
                </Link>
              </div>
              <div className="lg:hidden">
                <button
                  className="px-5 py-1"
                  aria-label="Menu"
                  aria-expanded={plainNavOpen}
                  onClick={() => setPlainNavOpen((prevOpen) => !prevOpen)}
                >
                  {plainNavOpen ? <Cross1Icon /> : <HamburgerMenuIcon />}
                </button>
              </div>
            </div>
          </div>
        </div>
        <div
          className={clsx("flex lg:hidden flex-col gap-2", {
            hidden: !plainNavOpen,
          })}
        >
          {currentUserNavigationData.items.map((item, index) => (
            <PlainNavigationItem item={item} key={index} />
          ))}
        </div>
        <div className="hidden lg:block">
          <NavigationMenu.Root
            value={openValue}
            onValueChange={handleValueChange}
          >
            <NavigationMenu.List className="flex gap-4">
              <div className="flex gap-4 flex-col lg:flex-row lg:items-center">
                {currentUserNavigationData.items.map((item, index) => (
                  <RadixNavigationItem
                    item={item}

                    itemValue={String(index)}
                    onTriggerClickMarker={handleTriggerClickMarker}
                    onExplicitDismiss={handleExplicitDismiss}
                    key={index}
                  />
                ))}

                <div className={styles.ViewportPosition}>
                  <NavigationMenu.Viewport
                    className={clsx(
                      styles.NavigationMenuViewport,
                      "bg-light-grey text-almost-black",
                    )}
                  />
                </div>
              </div>

              <NavigationMenu.Indicator
                className={styles.NavigationMenuIndicator}
              >
                <div className={styles.Arrow} />
              </NavigationMenu.Indicator>
            </NavigationMenu.List>
          </NavigationMenu.Root>
        </div>
      </div>
    </header>
  );
}
