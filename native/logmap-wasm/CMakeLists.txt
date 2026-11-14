cmake_minimum_required(VERSION 3.14)
project(spoolmark_logmap_wasm LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# Always vendor Eigen for reproducible WASM builds.
set(GC_ALWAYS_DOWNLOAD_EIGEN ON CACHE BOOL "" FORCE)
set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)

# geometry-central throws on bad meshes; catch those in the WASM API.
# EIGEN_MPL2_ONLY refuses LGPL Eigen headers so the shipped WASM stays
# MIT (geometry-central) + MPL-2.0/BSD (Eigen) — no LGPL.
if(EMSCRIPTEN)
  set(CMAKE_CXX_FLAGS "${CMAKE_CXX_FLAGS} -fexceptions -DEIGEN_MPL2_ONLY")
  add_compile_options(-fexceptions -DEIGEN_MPL2_ONLY)
endif()
add_compile_definitions(EIGEN_MPL2_ONLY)

add_subdirectory(geometry-central)

# Overlay: replace LGPL SimplicialLDLT PD solver with MPL2 ConjugateGradient.
# Must run after add_subdirectory so the geometry-central tree exists, and
# before compiling geometry-central objects (configure-time copy is enough
# because the overlay is the source path CMake already tracks after reconfigure).
set(_gc_pd_src "${CMAKE_CURRENT_SOURCE_DIR}/geometry-central/src/numerical/positive_definite_solvers.cpp")
set(_gc_pd_overlay "${CMAKE_CURRENT_SOURCE_DIR}/overlays/positive_definite_solvers.cpp")
if(EXISTS "${_gc_pd_overlay}")
  configure_file("${_gc_pd_overlay}" "${_gc_pd_src}" COPYONLY)
endif()

add_executable(logmap_wasm src/logmap_api.cpp)
target_link_libraries(logmap_wasm PRIVATE geometry-central)

if(EMSCRIPTEN)
  set_target_properties(logmap_wasm PROPERTIES
    OUTPUT_NAME "logmap"
    SUFFIX ".js"
  )
  target_compile_options(logmap_wasm PRIVATE -fexceptions)
  target_link_options(logmap_wasm PRIVATE
    "SHELL:-s MODULARIZE=1"
    "SHELL:-s EXPORT_ES6=1"
    "SHELL:-s EXPORT_NAME=createLogmapModule"
    "SHELL:-s ENVIRONMENT=web,worker,node"
    "SHELL:-s ALLOW_MEMORY_GROWTH=1"
    "SHELL:-s INITIAL_MEMORY=268435456"
    "SHELL:-s MAXIMUM_MEMORY=2147483648"
    "SHELL:-s STACK_SIZE=5242880"
    "SHELL:-s FILESYSTEM=0"
    "SHELL:-s DISABLE_EXCEPTION_CATCHING=0"
    "SHELL:-fexceptions"
    "SHELL:-s EXPORTED_FUNCTIONS=['_gc_compute_logmap','_gc_compute_logmap_ex','_gc_logmap_last_error','_malloc','_free']"
    "SHELL:-s EXPORTED_RUNTIME_METHODS=['ccall','cwrap','UTF8ToString','HEAPF64','HEAP32','HEAPU8','getValue','setValue']"
    "SHELL:-O2"
  )
endif()
