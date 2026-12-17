import { centreIds, managerCentre } from '../../../services/scope';
import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { db } from '../../../firebase';
import { doc, collection, query, where, onSnapshot } from 'firebase/firestore'; // Added updateDoc

import { Card, Tile, Count, Avatar, Contact, Empty } from '../../../components/j';
import { exportToCSV } from '../../../utils/exportUtils';
import StudentAcademicProfile from '../../../components/StudentAcademicProfile';
import { Ico, ic } from '../../../components/Ico';

const BatchDetails = () => {
    const { id } = useParams();
    const navigate = useNavigate();
    const [batch, setBatch] = useState(null);
    const [students, setStudents] = useState([]);
    const [loading, setLoading] = useState(true);
    const [selectedStudent, setSelectedStudent] = useState(null);
    const [searchTerm, setSearchTerm] = useState(""); // Search state

    useEffect(() => {
        let unsubscribeStudents = null;
        let unsubscribeBatch = null;

        const fetchBatchData = async () => {
            try {
                // 1. Subscribe to Batch Info in real-time
                const batchRef = doc(db, "batches", id);
                unsubscribeBatch = onSnapshot(batchRef, (batchSnap) => {
                    if (batchSnap.exists()) {
                        const batchData = { id: batchSnap.id, ...batchSnap.data() };
                        setBatch(batchData);

                        // 2. Subscribe to Students in this Batch in real-time
                        // Query specifically for students with this batch assigned - extremely fast!
                        if (!unsubscribeStudents) {
                            const admissionsRef = collection(db, "admissions");
                            const q = query(admissionsRef, where("batchAssigned", "==", batchSnap.data().name), ...(managerCentre() ? [where("centerId", "in", centreIds(managerCentre()))] : []));
                            
                            unsubscribeStudents = onSnapshot(q, (snapshot) => {
                                const studentList = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
                                // Sort by studentName client-side
                                studentList.sort((a, b) => (a.studentName || "").localeCompare(b.studentName || ""));
                                setStudents(studentList);
                                setLoading(false);
                            }, (error) => {
                                console.error("Error subscribing to students:", error);
                                setLoading(false);
                            });
                        }
                    } else {
                        alert("Batch not found!");
                        navigate('/staff/batches');
                    }
                }, (error) => {
                    console.error("Error subscribing to batch:", error);
                    setLoading(false);
                });
            } catch (error) {
                console.error("Error fetching data:", error);
                setLoading(false);
            }
        };

        fetchBatchData();

        return () => {
            if (unsubscribeBatch) unsubscribeBatch();
            if (unsubscribeStudents) unsubscribeStudents();
        };
    }, [id, navigate]);

    const handleExport = () => {
        if (students.length === 0) return alert("No students to export.");

        const data = students.map(s => ({
            "Roll Number": s.rollNumber || 'N/A',
            "Name": s.studentName,
            "Phone": s.phone,
            "Parent Phone": s.parentPhone,
            "Email": s.email || 'N/A',
            "Program": s.program,
            "Standard": s.standard || '-',
            "Batch": s.batchAssigned || batch?.name,
            "Counsellor": s.counsellorName || s.counsellor || s.bookedBy || s.enteredBy || s.createdBy || 'Team',
            "DOB": s.dob || '-',
            "Gender": s.gender || '-',
            "Category": s.category || '-',
            "Aadhar": s.aadhar || 'N/A',
            "Address": s.address ? `${s.address}, ${s.city || ''}`.replace(/,\s*$/, '') : (s.city || 'N/A'),
            "Previous School": s.previousSchool || 'N/A',
            "Source": s.source || 'Walk-in',
            "Admission Date": new Date(s.createdAt?.seconds * 1000).toLocaleDateString('en-IN')
        }));

        exportToCSV(data, `${batch?.name}_Students`);
    };

    const handleDownloadContacts = () => {
        if (students.length === 0) return alert("No students to download.");
        
        // Generate vCard (VCF) format
        let vcfContent = '';
        students.forEach(s => {
            if (s.phone) {
                // Ensure number has country code for WhatsApp link
                let phone = String(s.phone).replace(/\D/g, '');
                if (phone.length === 10) phone = `+91${phone}`;
                else if (phone.length === 12 && phone.startsWith('91')) phone = `+${phone}`;
                
                // Prefix contact name with a short batch identifier so they group together in phone search
                const shortBatch = batch.name ? batch.name.substring(0, 8).replace(/\s+/g, '_') : 'Batch';
                const contactName = `${shortBatch} - ${s.studentName || 'Student'}`;

                // VCard format strictly requires \r\n and the N property for some Apple/Android systems
                vcfContent += `BEGIN:VCARD\r\nVERSION:3.0\r\nN:;${contactName};;;\r\nFN:${contactName}\r\nTEL;TYPE=CELL:${phone}\r\nEND:VCARD\r\n`;
            }
        });

        if (!vcfContent) {
            return alert("No valid phone numbers found for enrolled students.");
        }

        // Create Blob and Download
        const blob = new Blob([vcfContent], { type: 'text/vcard;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', `${batch.name}_WA_Contacts.vcf`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        
        alert("✅ Contacts file downloaded!\n\nOpen this .vcf file on your phone or computer to import all students as contacts instantly. You can then search for them in WhatsApp to bulk-add them to a group!");
    };


    const filteredStudents = students.filter(s => {
        const search = searchTerm.toLowerCase();
        return (
            String(s.studentName || "").toLowerCase().includes(search) ||
            String(s.phone || "").includes(search) ||
            String(s.rollNumber || "").toLowerCase().includes(search)
        );
    });

    if (loading) return <div className="flex flex-col gap-4" aria-busy="true"><div className="jb-sk h-44 rounded-3xl" /><div className="jb-sk h-96 rounded-3xl" /></div>;
    if (!batch) return null;

    const seats = batch.totalSeats || batch.capacity || 60;
    const filled = Math.min(100, Math.round((students.length / Math.max(1, seats)) * 100));
    const dueN = students.filter(x => (Number(x.amount) || 0) - (Number(x.totalPaid) || 0) > 100).length;
    const startLabel = batch.startDate ? new Date(batch.startDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : null;

    return (
        <div className="flex flex-col gap-4 max-w-[1200px]">
            <button type="button" onClick={() => navigate('/staff/batches')} className="jb-act jb-act-line self-start">‹ All batches</button>

            {/* Hero: batch name, start date and how full it is */}
            <section className="jb-rise rounded-[24px] p-5 sm:p-6 flex flex-wrap items-center gap-5" style={{ background: 'var(--pine)', color: '#fff' }}>
                <div className="flex-1 min-w-[220px]">
                    <span className="inline-block text-[11.5px] font-bold px-3 py-1 rounded-full mb-2" style={{ background: 'rgba(255,255,255,.16)' }}>{String(batch.course || '').replace(/_/g, ' ')}</span>
                    <h1 className="text-[28px] sm:text-[34px] font-extrabold tracking-tight leading-tight">{ic(batch.name)}</h1>
                    <p className="text-[13.5px] mt-1" style={{ color: '#DCE8D2' }}><Ico e="🗓️" /> {ic(startLabel ? `Starts ${startLabel}` : 'Start date not set')} · {Math.max(0, seats - students.length)} seats left</p>
                    <div className="mt-3 h-2.5 rounded-full overflow-hidden max-w-[360px]" style={{ background: 'rgba(255,255,255,.18)' }}>
                        <span className="jb-growx block h-full rounded-full" style={{ width: `${filled}%`, background: '#C9E7A8' }} />
                    </div>
                </div>
                <div className="text-center rounded-[20px] px-5 py-3" style={{ background: 'rgba(255,255,255,.12)' }}>
                    <p className="text-[34px] font-extrabold leading-none"><Count value={students.length} /></p>
                    <p className="text-[12px] mt-1" style={{ color: '#DCE8D2' }}>of {ic(seats)} enrolled</p>
                </div>
            </section>

            <div className="jb-grid4">
                <Tile tone="blue" emoji="🎓" title="Enrolled" value={<Count value={students.length} />} sub={`${filled}% full`} />
                <Tile tone="sage" emoji="💺" title="Seats left" value={<Count value={Math.max(0, seats - students.length)} />} sub={`of ${seats}`} delay={60} />
                <Tile tone="coral" emoji="⏰" title="Fees pending" value={<Count value={dueN} />} sub="students with a balance" delay={120} />
                <Tile tone="lilac" emoji="👩‍🏫" title="Faculty" value={<Count value={(batch.faculty || []).length} />} sub="teaching this batch" delay={180} />
            </div>

            {(batch.faculty || []).length > 0 && (
                <Card title="Faculty team" delay={120}>
                    <div className="flex flex-wrap gap-2">
                        {batch.faculty.map((fac, i) => (
                            <span key={i} className="flex items-center gap-2 rounded-full pl-1.5 pr-3.5 py-1.5" style={{ background: 'var(--cream)' }}>
                                <Avatar name={fac.name} size={30} />
                                <span className="text-[13px]"><b>{ic(fac.name)}</b> <span style={{ color: 'var(--muted)' }}>· {ic(fac.subject)}</span></span>
                            </span>
                        ))}
                    </div>
                </Card>
            )}

            <Card title={`Students · ${students.length}`} delay={160}
                right={<div className="flex flex-wrap gap-2 justify-end">
                    <button type="button" onClick={handleDownloadContacts} className="jb-act" style={{ background: 'var(--wa-bg)', color: 'var(--wa)' }}><Ico e="💬" /> WhatsApp contacts</button>
                    <button type="button" onClick={handleExport} className="jb-act jb-act-line"><Ico e="⬇️" /> Export</button>
                </div>}>
                <label className="flex items-center gap-2.5 rounded-full px-4 h-[44px] mb-3" style={{ background: 'var(--cream)', boxShadow: '0 0 0 1px var(--line)' }}>
                    <span aria-hidden="true"><Ico e="🔎" /></span>
                    <input type="text" placeholder="Search by name, phone or roll no" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)}
                        aria-label="Search students" className="flex-1 min-w-0 text-[14px]" style={{ border: 0, background: 'transparent', outline: 'none', boxShadow: 'none' }} />
                </label>
                {filteredStudents.length === 0 ? <Empty emoji="🔎">{ic(searchTerm ? 'No matching students.' : 'No students in this batch yet.')}</Empty> : (
                    <ul className="flex flex-col gap-1.5">
                        {filteredStudents.map((std, i) => {
                            const bal = (Number(std.amount) || 0) - (Number(std.totalPaid) || 0);
                            return (
                                <li key={std.id} className="jb-row jb-rise flex flex-wrap items-center gap-3 rounded-2xl px-3 py-2.5" style={{ background: 'var(--cream)', animationDelay: `${Math.min(i, 12) * 30}ms` }}>
                                    <Avatar name={std.studentName} size={38} />
                                    <span className="flex-1 min-w-[140px]">
                                        <b className="block text-[14px] truncate">{ic(std.studentName)}</b>
                                        <span className="block text-[12px]" style={{ color: 'var(--muted)' }}>{ic(std.rollNumber ? `Roll ${std.rollNumber}` : 'Roll not given yet')} · {ic(std.phone)}</span>
                                    </span>
                                    <span className="jb-tag" style={{ background: bal > 100 ? 'var(--t-coral)' : 'var(--t-sage)', color: 'var(--ink)' }}>{ic(bal > 100 ? `₹${Math.round(bal).toLocaleString('en-IN')} due` : '✓ Fees clear')}</span>
                                    <Contact name={std.studentName} phone={std.parentPhone || std.phone} size="sm" />
                                    <button type="button" className="jb-act jb-act-line" onClick={() => setSelectedStudent(std)}>Marks</button>
                                    <Link to={`/staff/student/${std.id}`} className="jb-act jb-act-ink">Profile ›</Link>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </Card>

            {selectedStudent && (
                <StudentAcademicProfile
                    student={selectedStudent}
                    onClose={() => setSelectedStudent(null)}
                    onUpdate={(updatedStudent) => {
                        setStudents(prev => prev.map(s => s.id === updatedStudent.id ? updatedStudent : s));
                        setSelectedStudent(updatedStudent);
                    }}
                />
            )}
        </div>
    );
};

export default BatchDetails;
