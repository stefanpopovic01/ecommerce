import { useStaff } from "../auth/staff";

// A placeholder: step 3 replaces it with the layout and the menu.
export function HomePage() {
  const { state, logOut } = useStaff();
  if (state.status !== "staff") return null; // RequireStaff lets only staff in

  const { staff } = state;
  const name = [staff.first_name, staff.last_name].filter(Boolean).join(" ") || staff.email;
  const role = staff.is_superuser ? "sve dozvole" : staff.groups.join(", ") || "bez grupe";

  return (
    <main className="screen">
      <h1>Odsjaj panel</h1>
      <p>
        Prijavljeni ste kao {name} ({role}).
      </p>
      <button type="button" onClick={() => void logOut()}>
        Odjavi se
      </button>
    </main>
  );
}
