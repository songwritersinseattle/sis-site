import "prosemirror-view/style/prosemirror.css";
import "./MarkdownEditorField.css";
import {
  ProseMirror,
  ProseMirrorDoc,
  reactKeys,
  useEditorEventCallback,
  useEditorStateSelector,
  type NodeViewComponentProps,
} from "@handlewithcare/react-prosemirror";
import { markdown } from "@codemirror/lang-markdown";
import { EditorView } from "@codemirror/view";
import { createTheme } from "@uiw/codemirror-themes";
import CodeMirror, { type ReactCodeMirrorRef } from "@uiw/react-codemirror";
import { tags } from "@lezer/highlight";
import clsx from "clsx";
import {
  baseKeymap,
  toggleMark,
  setBlockType,
  wrapIn,
} from "prosemirror-commands";
import { dropCursor } from "prosemirror-dropcursor";
import { gapCursor } from "prosemirror-gapcursor";
import { history, redo, undo } from "prosemirror-history";
import {
  inputRules,
  textblockTypeInputRule,
  wrappingInputRule,
} from "prosemirror-inputrules";
import { keymap } from "prosemirror-keymap";
import type { Attrs, MarkType, Node, NodeType } from "prosemirror-model";
import {
  liftListItem,
  sinkListItem,
  splitListItem,
  wrapInList,
} from "prosemirror-schema-list";
import { EditorState, type Command } from "prosemirror-state";
import { goToNextCell, tableEditing } from "prosemirror-tables";
import { Dialog } from "radix-ui";
import {
  createContext,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Button } from "~/components/ui/Button";
import {
  FileUploadDialog,
  type UploadedFile,
} from "~/components/forms/FileUploadDialog";
import ClientOnly from "~/components/ClientOnly";
import { TextInput } from "~/components/forms/Forms";
import {
  ImageUploadDialog,
  type UploadedImage,
} from "~/components/forms/ImageUploadDialog";
import { Modal } from "~/components/ui/Modal";
import { useFieldContext } from "~/lib/field-context";
import { absoluteImagePath } from "~/lib/imagePaths";
import {
  markdownEditorParser,
  markdownEditorSchema as schema,
  markdownEditorSerializer,
} from "~/lib/markdownEditorSchema";

function emptyDoc(): Node {
  return schema.node("doc", null, [schema.node("paragraph")]);
}

function parseInitialDoc(markdownText: string): Node {
  const trimmed = markdownText.trim();
  if (!trimmed) return emptyDoc();
  return markdownEditorParser.parse(trimmed) ?? emptyDoc();
}

// Wrapped: a markdown paragraph is one long line, so without wrapping a page
// can only be edited by scrolling sideways.
const markdownSourceExtensions = [markdown(), EditorView.lineWrapping];

const markdownSourceTheme = createTheme({
  theme: "light",
  settings: {
    background: "#ffffff",
    foreground: "#000000",
    caret: "#000000",
    selection: "#bfdbfe",
    selectionMatch: "#bfdbfe",
    gutterBackground: "#ffffff",
    gutterForeground: "#000000",
  },
  styles: [
    { tag: tags.heading1, fontWeight: "bold" },
    { tag: tags.heading2, fontWeight: "bold" },
    { tag: tags.heading3, fontWeight: "bold" },
    { tag: tags.heading4, fontWeight: "bold" },
    { tag: tags.heading5, fontWeight: "bold" },
    { tag: tags.heading6, fontWeight: "bold" },
    { tag: tags.strong, fontWeight: "bold" },
    { tag: tags.emphasis, fontStyle: "italic" },
    { tag: tags.quote, color: "#4b5563", fontStyle: "italic" },
    { tag: tags.link, color: "#1d4ed8", textDecoration: "underline" },
    { tag: tags.url, color: "#1d4ed8" },
    { tag: tags.monospace, color: "#7c3aed" },
    { tag: tags.processingInstruction, color: "#9ca3af" },
    { tag: tags.labelName, color: "#4b5563" },
  ],
});

function buildPlugins() {
  const listItem = schema.nodes.list_item;
  return [
    reactKeys(),
    inputRules({
      rules: [
        wrappingInputRule(/^\s*>\s$/, schema.nodes.blockquote),
        wrappingInputRule(/^\s*([-+*])\s$/, schema.nodes.bullet_list),
        wrappingInputRule(
          /^(\d+)\.\s$/,
          schema.nodes.ordered_list,
          (match) => ({ order: Number(match[1]) }),
          (match, node) =>
            node.childCount + node.attrs.order === Number(match[1]),
        ),
        textblockTypeInputRule(
          /^(#{1,6})\s$/,
          schema.nodes.heading,
          (match) => ({
            level: match[1].length,
          }),
        ),
      ],
    }),
    keymap({
      "Mod-b": toggleMark(schema.marks.strong),
      "Mod-i": toggleMark(schema.marks.em),
      "Mod-z": undo,
      "Mod-y": redo,
      "Mod-Shift-z": redo,
      // In a table cell these move between cells (Enter too, since a cell is
      // one line of text); elsewhere they fall through to the list commands.
      Tab: goToNextCell(1),
      "Shift-Tab": goToNextCell(-1),
      Enter: goToNextCell(1),
    }),
    keymap({
      Enter: splitListItem(listItem),
      Tab: sinkListItem(listItem),
      "Shift-Tab": liftListItem(listItem),
    }),
    keymap(baseKeymap),
    tableEditing(),
    dropCursor(),
    gapCursor(),
    history(),
  ];
}

function markActive(state: EditorState, type: MarkType): boolean {
  const { from, to, empty } = state.selection;
  if (empty) {
    return !!type.isInSet(state.storedMarks ?? state.selection.$from.marks());
  }
  return state.doc.rangeHasMark(from, to, type);
}

function blockActive(
  state: EditorState,
  type: NodeType,
  attrs: Attrs = {},
): boolean {
  const { $from, to } = state.selection;
  return to <= $from.end() && $from.parent.hasMarkup(type, attrs);
}

// For wrapping nodes like lists and blockquotes, the selection's immediate
// parent is the paragraph inside them, not the wrapper itself — so this
// walks up the ancestor chain instead of checking $from.parent directly.
function wrapActive(state: EditorState, type: NodeType): boolean {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) {
    if ($from.node(d).type === type) return true;
  }
  return false;
}

function useCommand(command: Command) {
  return useEditorEventCallback((view) => {
    command(view.state, view.dispatch, view);
    view.focus();
  });
}

function ToolbarButton({
  label,
  title,
  onClick,
  active,
  className,
}: {
  label: ReactNode;
  title: string;
  onClick: () => void;
  active?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      title={title}
      // Use onMouseDown + preventDefault so the editor selection isn't
      // dropped by a focus change before the command runs.
      onMouseDown={(e) => {
        e.preventDefault();
        onClick();
      }}
      className={clsx(
        "px-2 py-1 text-sm border border-black",
        active ? "bg-black text-white" : "bg-white hover:bg-gray-100",
        className,
      )}
    >
      {label}
    </button>
  );
}

function LinkDialog({
  open,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (url: string) => void;
}) {
  return (
    <Modal open={open} onOpenChange={onOpenChange} className="w-full max-w-md">
      <Dialog.Title className="font-serif text-xl font-bold mb-4">
        Insert link
      </Dialog.Title>
      <LinkForm onOpenChange={onOpenChange} onSubmit={onSubmit} />
    </Modal>
  );
}

// Holds the URL draft. Radix unmounts the dialog content when it closes, so
// this remounts (and starts empty) each time the dialog opens.
function LinkForm({
  onOpenChange,
  onSubmit,
}: {
  onOpenChange: (open: boolean) => void;
  onSubmit: (url: string) => void;
}) {
  const [url, setUrl] = useState("");

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        // The dialog is portalled out of the page form in the DOM, but React
        // events still bubble to it, which would save the page.
        e.stopPropagation();
        const trimmed = url.trim();
        if (trimmed) onSubmit(trimmed);
        onOpenChange(false);
      }}
    >
      <TextInput
        // eslint-disable-next-line jsx-a11y/no-autofocus -- this mounts inside a just-opened Radix Dialog, which already moves focus into itself; autofocusing the primary field here matches modal-dialog UX guidance rather than the page-load anti-pattern the rule targets
        autoFocus
        type="url"
        placeholder="https://example.com"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        className="mb-6"
      />
      <div className="flex justify-end gap-3">
        <Dialog.Close asChild>
          <button
            type="button"
            className="px-6 py-2 rounded-full border-2 border-black hover:bg-gray-100"
          >
            Cancel
          </button>
        </Dialog.Close>
        <Button type="submit">Insert</Button>
      </div>
    </form>
  );
}

function Toolbar({ uploads }: { uploads: boolean }) {
  const bold = useCommand(toggleMark(schema.marks.strong));
  const italic = useCommand(toggleMark(schema.marks.em));
  const paragraph = useCommand(setBlockType(schema.nodes.paragraph));
  const h2 = useCommand(setBlockType(schema.nodes.heading, { level: 2 }));
  const h3 = useCommand(setBlockType(schema.nodes.heading, { level: 3 }));
  const bulletList = useCommand(wrapInList(schema.nodes.bullet_list));
  const orderedList = useCommand(wrapInList(schema.nodes.ordered_list));
  const blockquote = useCommand(wrapIn(schema.nodes.blockquote));
  const undoCommand = useCommand(undo);
  const redoCommand = useCommand(redo);

  const [linkDialogOpen, setLinkDialogOpen] = useState(false);

  const applyLink = useEditorEventCallback((view, url: string) => {
    toggleMark(schema.marks.link, { href: url })(
      view.state,
      view.dispatch,
      view,
    );
    view.focus();
  });

  const [imageDialogOpen, setImageDialogOpen] = useState(false);

  const insertImage = useEditorEventCallback(
    (view, { url, alt }: UploadedImage) => {
      const image = schema.nodes.image.create({ src: url, alt });
      view.dispatch(view.state.tr.replaceSelectionWith(image, false));
      view.focus();
    },
  );

  const [fileDialogOpen, setFileDialogOpen] = useState(false);

  const insertFileLink = useEditorEventCallback(
    (view, { url, text, filename }: UploadedFile) => {
      const { from, to, empty } = view.state.selection;
      const mark = schema.marks.link.create({ href: url });
      view.dispatch(
        !text && !empty
          ? view.state.tr.addMark(from, to, mark)
          : view.state.tr.replaceSelectionWith(
              schema.text(text || filename, [mark]),
              false,
            ),
      );
      view.focus();
    },
  );

  const link = useEditorEventCallback((view) => {
    if (markActive(view.state, schema.marks.link)) {
      toggleMark(schema.marks.link)(view.state, view.dispatch, view);
      view.focus();
      return;
    }
    setLinkDialogOpen(true);
  });

  const isBold = useEditorStateSelector((state) =>
    markActive(state, schema.marks.strong),
  );
  const isItalic = useEditorStateSelector((state) =>
    markActive(state, schema.marks.em),
  );
  const isLink = useEditorStateSelector((state) =>
    markActive(state, schema.marks.link),
  );
  const isParagraph = useEditorStateSelector((state) =>
    blockActive(state, schema.nodes.paragraph),
  );
  const isH2 = useEditorStateSelector((state) =>
    blockActive(state, schema.nodes.heading, { level: 2 }),
  );
  const isH3 = useEditorStateSelector((state) =>
    blockActive(state, schema.nodes.heading, { level: 3 }),
  );
  const isBulletList = useEditorStateSelector((state) =>
    wrapActive(state, schema.nodes.bullet_list),
  );
  const isOrderedList = useEditorStateSelector((state) =>
    wrapActive(state, schema.nodes.ordered_list),
  );
  const isBlockquote = useEditorStateSelector((state) =>
    wrapActive(state, schema.nodes.blockquote),
  );

  return (
    <div className="markdown-editor-toolbar flex flex-wrap gap-1 border-b-2 border-black bg-white p-1">
      <ToolbarButton label="B" title="Bold" onClick={bold} active={isBold} />
      <ToolbarButton
        label="I"
        title="Italic"
        onClick={italic}
        active={isItalic}
      />
      <ToolbarButton label="Link" title="Link" onClick={link} active={isLink} />
      {uploads && (
        <>
          <ToolbarButton
            label="Image"
            title="Upload an image"
            onClick={() => setImageDialogOpen(true)}
          />
          <ImageUploadDialog
            open={imageDialogOpen}
            onOpenChange={setImageDialogOpen}
            onUploaded={insertImage}
          />
          <ToolbarButton
            label="File"
            title="Upload a file and link to it"
            onClick={() => setFileDialogOpen(true)}
          />
          <FileUploadDialog
            open={fileDialogOpen}
            onOpenChange={setFileDialogOpen}
            onUploaded={insertFileLink}
          />
        </>
      )}
      {/* eslint-disable-next-line jsx-a11y/prefer-tag-over-role -- this is a toolbar button group, not a form; `fieldset` would add form semantics (and browser default styling) that don't apply here. `role="group"` matches the WAI-ARIA APG pattern for toolbar segments. */}
      <div className="flex" role="group" aria-label="Block type">
        <ToolbarButton
          label="¶"
          title="Paragraph"
          onClick={paragraph}
          active={isParagraph}
        />
        <ToolbarButton
          label="H2"
          title="Heading 2"
          onClick={h2}
          active={isH2}
          className="-ml-px"
        />
        <ToolbarButton
          label="H3"
          title="Heading 3"
          onClick={h3}
          active={isH3}
          className="-ml-px"
        />
      </div>
      <ToolbarButton
        label="• List"
        title="Bullet list"
        onClick={bulletList}
        active={isBulletList}
      />
      <ToolbarButton
        label="1. List"
        title="Numbered list"
        onClick={orderedList}
        active={isOrderedList}
      />
      <ToolbarButton
        label="❝"
        title="Blockquote"
        onClick={blockquote}
        active={isBlockquote}
      />
      <ToolbarButton label="↺" title="Undo" onClick={undoCommand} />
      <ToolbarButton label="↻" title="Redo" onClick={redoCommand} />
      <LinkDialog
        open={linkDialogOpen}
        onOpenChange={setLinkDialogOpen}
        onSubmit={applyLink}
      />
    </div>
  );
}

function newEditorState(markdown: string): EditorState {
  return EditorState.create({
    doc: parseInitialDoc(markdown),
    plugins: buildPlugins(),
  });
}

const ImageBaseUrlContext = createContext<string | undefined>(undefined);

// Resolves a relative image path for display only: the document keeps the path
// as written, so saving doesn't rewrite it.
function ImageView({
  nodeProps,
  ref,
  children: _children,
  ...props
}: NodeViewComponentProps) {
  const baseUrl = useContext(ImageBaseUrlContext);
  const { src, alt, title } = nodeProps.node.attrs as {
    src: string;
    alt: string | null;
    title: string | null;
  };
  return (
    <img
      {...props}
      ref={ref}
      src={baseUrl === undefined ? src : absoluteImagePath(src, baseUrl)}
      alt={alt ?? ""}
      title={title ?? undefined}
    />
  );
}

// Must be a stable reference, so it is defined outside the components.
const nodeViewComponents = { image: ImageView };

type EditorMode = "wysiwyg" | "source";

const escapeLinkText = (text: string) => text.replace(/[\\[\]]/g, "\\$&");

function MarkdownEditor({
  label,
  defaultMode,
  imageBaseUrl,
  uploads,
}: {
  label?: string;
  defaultMode: EditorMode;
  imageBaseUrl?: string;
  uploads: boolean;
}) {
  const field = useFieldContext<string | null>();
  const [mode, setMode] = useState<EditorMode>(defaultMode);
  const [editorState, setEditorState] = useState(() =>
    newEditorState(field.state.value ?? ""),
  );

  const sourceRef = useRef<ReactCodeMirrorRef>(null);
  const [imageDialogOpen, setImageDialogOpen] = useState(false);

  const [fileDialogOpen, setFileDialogOpen] = useState(false);

  // Source mode's counterparts of the toolbar's Image and File buttons. The
  // editor's change handler carries the insertion to the field.
  function insertImageSource({ url, alt }: UploadedImage) {
    const view = sourceRef.current?.view;
    if (!view) return;
    view.dispatch(
      view.state.replaceSelection(`![${escapeLinkText(alt)}](${url})`),
    );
  }

  function insertFileSource({ url, text, filename }: UploadedFile) {
    const view = sourceRef.current?.view;
    if (!view) return;
    const { from, to } = view.state.selection.main;
    const label = text
      ? escapeLinkText(text)
      : view.state.sliceDoc(from, to) || escapeLinkText(filename);
    view.dispatch(view.state.replaceSelection(`[${label}](${url})`));
  }

  return (
    <div className="mb-4">
      <div className="flex items-center justify-between mb-1">
        {label && <label className="block font-bold">{label}</label>}
        <div className="ml-auto flex gap-3">
          {uploads && mode === "source" && (
            <>
              <button
                type="button"
                className="text-xs underline text-gray-600 hover:text-black"
                onClick={() => setImageDialogOpen(true)}
              >
                Upload an image
              </button>
              <ImageUploadDialog
                open={imageDialogOpen}
                onOpenChange={setImageDialogOpen}
                onUploaded={insertImageSource}
              />
              <button
                type="button"
                className="text-xs underline text-gray-600 hover:text-black"
                onClick={() => setFileDialogOpen(true)}
              >
                Upload a file
              </button>
              <FileUploadDialog
                open={fileDialogOpen}
                onOpenChange={setFileDialogOpen}
                onUploaded={insertFileSource}
              />
            </>
          )}
          <button
            type="button"
            className="text-xs underline text-gray-600 hover:text-black"
            onClick={() => {
              if (mode === "source") {
                // Re-parse in case the source was hand-edited while in this mode.
                setEditorState(newEditorState(field.state.value ?? ""));
              }
              setMode(mode === "wysiwyg" ? "source" : "wysiwyg");
            }}
          >
            {mode === "wysiwyg" ? "Edit Markdown source" : "Back to rich text"}
          </button>
        </div>
      </div>

      {mode === "wysiwyg" ? (
        <ImageBaseUrlContext.Provider value={imageBaseUrl}>
          <ProseMirror
            state={editorState}
            nodeViewComponents={nodeViewComponents}
            dispatchTransaction={(tr) => {
              const newState = editorState.apply(tr);
              setEditorState(newState);
              if (tr.docChanged) {
                field.handleChange(
                  markdownEditorSerializer.serialize(newState.doc).trim(),
                );
              }
            }}
          >
            <div className="markdown-editor border-2 border-black bg-white">
              <Toolbar uploads={uploads} />
              <ProseMirrorDoc className="prose max-w-none" />
            </div>
          </ProseMirror>
        </ImageBaseUrlContext.Provider>
      ) : (
        <CodeMirror
          ref={sourceRef}
          className="border-2 border-black text-sm"
          value={field.state.value ?? ""}
          onChange={(value) => field.handleChange(value)}
          minHeight="8rem"
          maxHeight="24rem"
          theme={markdownSourceTheme}
          extensions={markdownSourceExtensions}
          basicSetup={{
            lineNumbers: false,
            foldGutter: false,
            highlightActiveLine: false,
            highlightActiveLineGutter: false,
            autocompletion: false,
            closeBrackets: false,
          }}
        />
      )}
    </div>
  );
}

/**
 * `defaultMode` is the mode it opens in. The rich-text mode holds CommonMark,
 * pipe tables, and raw HTML as opaque blocks it writes back as found (see
 * `markdownEditorSchema`); it rewrites anything else as the editor
 * understands it, and drops what it can't. For content that may hold such
 * things, like the CMS's pages and posts, decide with `markdownEditorMode`;
 * the toggle above the editor still switches.
 *
 * `uploads` offers uploading into the CMS image and file libraries, for pages
 * and posts only: other markdown (bios, descriptions) is rendered without
 * images.
 *
 * `imageBaseUrl` is where relative image paths are shown from in rich text; it
 * should match the one the content is rendered with (see `imagePaths`).
 */
export function MarkdownEditorField({
  label,
  defaultMode = "wysiwyg",
  imageBaseUrl,
  uploads = false,
}: {
  label?: string;
  defaultMode?: EditorMode;
  imageBaseUrl?: string;
  uploads?: boolean;
}) {
  return (
    <ClientOnly
      fallback={
        <div className="mb-4">
          {label && <label className="block font-bold mb-1">{label}</label>}
          <div className="h-32 w-full border-2 border-black bg-gray-100" />
        </div>
      }
    >
      <MarkdownEditor
        label={label}
        defaultMode={defaultMode}
        imageBaseUrl={imageBaseUrl}
        uploads={uploads}
      />
    </ClientOnly>
  );
}
