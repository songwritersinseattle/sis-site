import clsx from "clsx";
import type React from "react";
import { useState } from "react";

const currencyFormat = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 0,
});

export type AmountSelectProps = {
  amount: number | null;
  setAmount: React.Dispatch<React.SetStateAction<number | null>>;
};

export default function AmountSelect({ amount, setAmount }: AmountSelectProps) {
  const [customAmountSelected, setCustomAmountSelected] = useState(false);
  const [customAmountInputValue, setCustomAmountInputValue] = useState("");

  return (
    <>
      <div className="grid grid-cols-2 gap-4 mb-4">
        {[500, 1000, 2000, 5000, 10000].map((buttonAmount) => (
          <button
            key={buttonAmount}
            className={clsx(
              "text-white rounded-md cursor-pointer",
              buttonAmount === amount ? "bg-almost-black" : "bg-sis-red",
            )}
            onClick={() => {
              setAmount(buttonAmount);
              setCustomAmountInputValue("");
              setCustomAmountSelected(false);
            }}
          >
            {currencyFormat.format(buttonAmount / 100.0)}
          </button>
        ))}
        <button
          className={clsx(
            "text-white rounded-md cursor-pointer",
            customAmountSelected ? "bg-almost-black" : "bg-sis-red",
          )}
          onClick={() => {
            setAmount(null);
            setCustomAmountSelected(true);
          }}
        >
          Custom amount
        </button>
      </div>

      {customAmountSelected && (
        <div className="flex mb-4">
          <div className="bg-neutral-200 border-almost-black rounded-l-md border-1 border-r-0 px-2">
            $
          </div>
          <input
            type="number"
            className="grow-1 border-1 border-almost-black border-l-neutral-300 rounded-r-md px-2"
            value={customAmountInputValue}
            onChange={(event) => {
              setCustomAmountInputValue(event.target.value);

              const parsedAmount = parseFloat(event.target.value);
              if (!Number.isNaN(parsedAmount)) {
                setAmount(parsedAmount * 100.0);
              }
            }}
          />
        </div>
      )}
    </>
  );
}
