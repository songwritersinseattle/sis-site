import { Heading } from "@react-email/components";
import { Layout } from "~/emails/components/Layout.server";
import { Paragraph } from "~/emails/components/Paragraph.server";

export type FormSubmissionField = {
  name: string;
  value: string;
};

export type FormSubmissionProps = {
  formName: string;
  data: FormSubmissionField[];
};

export function FormSubmission({ formName, data }: FormSubmissionProps) {
  return (
    <Layout previewText={`New response submitted to ${formName}`}>
      <Paragraph>New response submitted to {formName}:</Paragraph>
      {data.map(({ name, value }, index) => (
        <div key={`${index}-${name}`}>
          <Heading
            as="h3"
            className="font-sans-serif text-sm font-bold text-almost-black"
          >
            {name}
          </Heading>
          <Paragraph>{value || "—"}</Paragraph>
        </div>
      ))}
    </Layout>
  );
}
