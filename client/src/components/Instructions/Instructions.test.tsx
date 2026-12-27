import React from "react";
import { render, screen } from "@testing-library/react";
import { Instruction } from "./Instructions";

test.each(["interactive", "text"])("%s instructions embed the introduction video", (style) => {
  render(<Instruction style={style} />);

  expect(screen.getByTitle(/^Introduction to /)).toHaveAttribute(
    "src",
    "https://www.youtube.com/embed/8iBYrB4D89A"
  );
});
