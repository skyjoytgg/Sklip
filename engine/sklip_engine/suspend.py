"""Mettre en pause / reprendre une analyse pendant que le streamer enregistre (Sky, 29/11).

L'appli connaît le processus du moteur qui analyse ; on gèle ce processus et tous ceux qu'il a lancés (FFmpeg…)
avec NtSuspendProcess / NtResumeProcess de Windows : plus aucun calcul, rien n'est perdu, ça reprend où ça en était.
"""
from __future__ import annotations

import sys


def descendants(pid: int) -> list[int]:
    """`pid` et tous ses descendants (enfants, petits-enfants…), le parent en premier."""
    import ctypes
    from ctypes import wintypes

    class PROCESSENTRY32W(ctypes.Structure):
        _fields_ = [("dwSize", wintypes.DWORD), ("cntUsage", wintypes.DWORD), ("th32ProcessID", wintypes.DWORD),
                    ("th32DefaultHeapID", ctypes.c_size_t), ("th32ModuleID", wintypes.DWORD),
                    ("cntThreads", wintypes.DWORD), ("th32ParentProcessID", wintypes.DWORD),
                    ("pcPriClassBase", ctypes.c_long), ("dwFlags", wintypes.DWORD), ("szExeFile", ctypes.c_wchar * 260)]

    k32 = ctypes.WinDLL("kernel32", use_last_error=True)
    k32.CreateToolhelp32Snapshot.restype = wintypes.HANDLE
    snap = k32.CreateToolhelp32Snapshot(0x2, 0)          # TH32CS_SNAPPROCESS
    children: dict[int, list[int]] = {}
    try:
        e = PROCESSENTRY32W()
        e.dwSize = ctypes.sizeof(e)
        ok = k32.Process32FirstW(snap, ctypes.byref(e))
        while ok:
            children.setdefault(e.th32ParentProcessID, []).append(e.th32ProcessID)
            ok = k32.Process32NextW(snap, ctypes.byref(e))
    finally:
        k32.CloseHandle(snap)
    out, todo = [], [pid]
    while todo:
        p = todo.pop(0)
        if p in out:
            continue
        out.append(p)
        todo += [c for c in children.get(p, []) if c != p]
    return out


def set_paused(pid: int, paused: bool) -> int:
    """Gèle (ou dégèle) `pid` et ses descendants. Renvoie le nombre de processus touchés."""
    if sys.platform != "win32":
        import os
        import signal
        os.kill(pid, signal.SIGSTOP if paused else signal.SIGCONT)
        return 1
    import ctypes
    from ctypes import wintypes
    k32 = ctypes.WinDLL("kernel32", use_last_error=True)
    k32.OpenProcess.restype = wintypes.HANDLE
    ntdll = ctypes.WinDLL("ntdll")
    fn = ntdll.NtSuspendProcess if paused else ntdll.NtResumeProcess
    n = 0
    for p in descendants(pid):
        h = k32.OpenProcess(0x0800, False, p)             # PROCESS_SUSPEND_RESUME
        if not h:
            continue
        try:
            if fn(wintypes.HANDLE(h)) == 0:
                n += 1
        finally:
            k32.CloseHandle(h)
    return n
