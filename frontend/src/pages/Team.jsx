import { useState } from "react";
import { Plus } from "lucide-react";
import { patch, post, useApi } from "../api.js";
import { useApp } from "../app-context.jsx";
import { useAuth } from "../auth.jsx";
import { ago, initials } from "../format.js";
import { Field, Head, Load, Modal, Pill } from "../ui.jsx";

const ROLES = [["admin", "Admin: everything, including users and settings"], ["manager", "Manager: all sales data, reports, products"], ["sales", "Sales: only their own customers"]];

function AddMember({ onClose, onSaved }) {
  const { toast } = useApp();
  const [f, setF] = useState({ name: "", email: "", role: "sales", password: "" });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async (e) => {
    e.preventDefault(); setBusy(true);
    try { await post("/team", f); toast("Account created. Give them the temporary password; they must change it on first sign-in."); onSaved(); } catch (x) { toast(x.message, "err"); }
    setBusy(false);
  };
  return (
    <Modal open onClose={onClose} title="Add a team member">
      <form onSubmit={save} className="stack">
        <Field label="Name">{(id) => <input id={id} value={f.name} onChange={set("name")} required />}</Field>
        <Field label="Work email">{(id) => <input id={id} type="email" value={f.email} onChange={set("email")} required />}</Field>
        <Field label="Role">{(id) => <select id={id} value={f.role} onChange={set("role")}>{ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}</Field>
        <Field label="Temporary password" hint="At least 8 characters.">{(id) => <input id={id} type="text" value={f.password} onChange={set("password")} minLength={8} required autoComplete="off" />}</Field>
        <div className="row end"><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" disabled={busy}>Create account</button></div>
      </form>
    </Modal>
  );
}

export default function Team() {
  const { toast } = useApp();
  const { user } = useAuth();
  const { data, error, reload } = useApi("/team");
  const { data: audit, reload: reloadAudit } = useApi("/audit?limit=60");
  const [adding, setAdding] = useState(false);
  const act = async (fn, msg) => { try { await fn(); toast(msg); } catch (e) { toast(e.message, "err"); } reload(); reloadAudit(); };
  const reset = (u) => {
    const pw = window.prompt(`New temporary password for ${u.name} (8+ characters):`);
    if (pw) act(() => patch(`/team/${u.id}`, { password: pw }), "Password reset.");
  };
  return (
    <>
      <Head title="Team" sub="Who can sign in to your company workspace, and what they can see.">
        <button className="btn" onClick={() => setAdding(true)}><Plus size={16} /> Add member</button>
      </Head>
      <Load d={data} e={error}>
        {data && (
          <div className="table-wrap"><table>
            <thead><tr><th>Person</th><th>Role</th><th>Customers</th><th>Last sign-in</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>{data.map((u) => {
              const self = u.id === user.id;
              return (
                <tr key={u.id}>
                  <td><div className="who"><b className="avatar">{initials(u.name)}</b><div><b>{u.name}</b><small>{u.email}</small></div></div></td>
                  <td><select aria-label={`Role of ${u.name}`} value={u.role} disabled={self} onChange={(e) => act(() => patch(`/team/${u.id}`, { role: e.target.value }), "Role updated.")}>{ROLES.map(([v]) => <option key={v} value={v}>{v}</option>)}</select></td>
                  <td>{u.contacts}</td><td>{ago(u.last_login)}</td>
                  <td>{!u.active ? <Pill tone="Cold">Deactivated</Pill> : u.pending_password ? <Pill tone="Warm">Invited</Pill> : <Pill tone="ok">Active</Pill>}</td>
                  <td>{self ? <span className="muted">You</span> : (
                    <div className="row">
                      <button className="link" onClick={() => act(() => patch(`/team/${u.id}`, { active: !u.active }), u.active ? "Account deactivated." : "Account reactivated.")}>{u.active ? "Deactivate" : "Activate"}</button>
                      <button className="link" onClick={() => reset(u)}>Reset password</button>
                      {u.contacts > 0 && <button className="link" onClick={() => window.confirm(`Move ${u.name}'s ${u.contacts} customers to you?`) && act(() => post(`/team/${u.id}/transfer/${user.id}`), "Customers moved to you.")}>Take over customers</button>}
                    </div>
                  )}</td>
                </tr>
              );
            })}</tbody>
          </table></div>
        )}
      </Load>
      <section className="panel audit"><h2>Activity log</h2>
        {(audit || []).map((a) => <p key={a.id} className="line"><Pill>{a.action}</Pill><span><b>{a.user}</b> {a.detail}</span><small className="muted">{ago(a.created)}</small></p>)}
      </section>
      {adding && <AddMember onClose={() => setAdding(false)} onSaved={() => { setAdding(false); reload(); reloadAudit(); }} />}
    </>
  );
}
