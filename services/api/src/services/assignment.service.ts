export type Officer = { id:string; name:string; department:string; active:boolean };
export function assignOfficer(officers: Officer[], department: string): Officer | undefined { return officers.find(o => o.department === department && o.active); }
