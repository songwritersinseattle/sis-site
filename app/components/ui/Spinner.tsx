import type { CSSProperties } from "react";
import styles from "./Spinner.module.css";

export type SpinnerProps = {
  size?: string;
};

export default function Spinner({ size }: SpinnerProps) {
  return (
    <div
      className={styles["lds-spinner"]}
      style={{ "--spinner-size": size ?? "1rlh" } as CSSProperties}
    >
      <div></div>
      <div></div>
      <div></div>
      <div></div>
      <div></div>
      <div></div>
      <div></div>
      <div></div>
      <div></div>
      <div></div>
      <div></div>
      <div></div>
    </div>
  );
}
