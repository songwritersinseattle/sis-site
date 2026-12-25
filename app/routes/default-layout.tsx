import { Outlet } from "react-router";

export default function DefaultLayout() {
  return (
    <div className="max-w-200 ml-auto mr-auto px-5">
      <Outlet />
    </div>
  );
}
