export function staffNavigation(roles, caps) {
  const admin = roles.includes("Admin");
  const clinic = roles.includes("Clinic Admin");
  const reception = roles.includes("Receptionist");
  const clinicalGroup =
    admin || clinic ? "clinic" : reception ? "frontDesk" : "lab";
  const groups = new Map(
    ["clinic", "frontDesk", "lab", "administration"].map((id) => [id, []]),
  );
  const add = (group, link, allowed) => {
    if (allowed === true) groups.get(group).push(link);
  };
  add(clinicalGroup, "requests", caps.requests);
  if (clinicalGroup !== "lab") add(clinicalGroup, "patients", caps.patients);
  add(clinicalGroup, "bookings", caps.bookingView);
  add(clinicalGroup, "queue", caps.queue);
  add("clinic", "professionals", caps.operations && caps.professionals);
  if (clinicalGroup !== "lab")
    add(
      clinicalGroup,
      "schedule",
      caps.operations && (caps.schedules || caps.serviceHours),
    );
  if (clinic && !admin)
    add("clinic", "website-updates", caps.operations && caps.schedules);
  add("lab", "lab", caps.lab);
  if (clinicalGroup === "lab") {
    add("lab", "patients", caps.patients);
    add(
      "lab",
      "schedule",
      caps.operations && (caps.schedules || caps.serviceHours),
    );
  }
  add("administration", "directory", caps.directory);
  if (admin)
    add("administration", "website-updates", caps.operations && caps.schedules);
  add("administration", "registry", caps.operations && caps.centerSettings);
  return Array.from(groups, ([id, links]) => ({ id, links })).filter(
    ({ links }) => links.length,
  );
}
