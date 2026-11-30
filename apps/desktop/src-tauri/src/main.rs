// Release builds must not open a console window behind the pet.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    bozo_lib::run()
}
