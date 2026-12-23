use crate::service::Result;
use win32job::Job;
use windows_sys::Win32::{
    System::JobObjects::{
        JOBOBJECT_BASIC_ACCOUNTING_INFORMATION, JobObjectBasicAccountingInformation,
        QueryInformationJobObject,
    },
    UI::Shell::SetCurrentProcessExplicitAppUserModelID,
};

#[allow(unsafe_code)]
pub fn register() -> Result<Job> {
    // SAFETY: w! supplies a static, NUL-terminated UTF-16 string. This runs before any UI.
    let result =
        unsafe { SetCurrentProcessExplicitAppUserModelID(windows_sys::w!("Anicode.Desktop")) };
    if result < 0 {
        return Err(format!("Could not set Anicode's taskbar identity ({result:#x})").into());
    }
    let group = Job::create()?;
    group.assign_current_process()?;
    Ok(group)
}

#[allow(unsafe_code)]
pub fn check_group(group: &Job) -> Result<()> {
    let mut info = JOBOBJECT_BASIC_ACCOUNTING_INFORMATION::default();
    // SAFETY: the owned job outlives the call. The output type and byte count match
    // JobObjectBasicAccountingInformation, and the returned-length pointer is optional.
    let ok = unsafe {
        QueryInformationJobObject(
            group.handle() as _,
            JobObjectBasicAccountingInformation,
            std::ptr::from_mut(&mut info).cast(),
            size_of_val(&info) as u32,
            std::ptr::null_mut(),
        )
    };
    if ok == 0 {
        return Err(std::io::Error::last_os_error().into());
    }
    if info.ActiveProcesses < 3 {
        return Err("Expected Anicode, WebView2 and the service in one job.".into());
    }
    Ok(())
}
