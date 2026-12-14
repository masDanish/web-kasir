import { Suspense } from "react";
import { AppName, AppTitle } from "@/components/app-name";
import { LoginForm } from "./form";

export default function Page() {
  return (
    <>
      <Suspense>
        <AppTitle title="Masuk" />
      </Suspense>
      <LoginForm
        name={
          <Suspense fallback="aplikasi">
            <AppName />
          </Suspense>
        }
      />
    </>
  );
}
